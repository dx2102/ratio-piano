// 练习页的出题和判分逻辑，不碰 DOM，可以直接在 node 里测（scripts/test_quiz.mjs）
import { runUserCode, planScore, forceTuning, SR } from './engine.js'

// ---------- 比例的小工具 ----------

// 乐谱里的比例算出来是浮点数，用连分数还原成分数。乐谱里的分母都不大，maxDen 足够
export function toFraction(x, maxDen = 100000) {
  let [h0, h1, k0, k1] = [0, 1, 1, 0]
  let v = x
  for (let i = 0; i < 40; i++) {
    const a = Math.floor(v)
    ;[h0, h1] = [h1, a * h1 + h0]
    ;[k0, k1] = [k1, a * k1 + k0]
    if (k1 > maxDen) return [h0, k0]
    if (Math.abs(h1 / k1 - x) < 1e-9 * x) return [h1, k1]
    v = 1 / (v - a)
  }
  return [h1, k1]
}

export function fmtRatio(x) {
  const [a, b] = toFraction(x)
  return b === 1 ? String(a) : a + '/' + b
}

// 移到 [1, 2) 这个八度里。0（休止符）和负数原样返回，不然下面的循环永远停不下来
export function octaveReduce(x) {
  if (!(x > 0) || !isFinite(x)) return x
  while (x >= 2) x /= 2
  while (x < 1) x *= 2
  return x
}

export const cents = (x) => 1200 * Math.log2(x)

// ---------- 狼音程检查 ----------

// 和这些纯音程只差不到 WOLF_CENTS 音分、又不相等的，算狼音程。
// 一个音差（81/80）约 21.5 音分，所以 9/8 和 10/9 选错时能抓到，又不会把 6/5 和 5/4 这种正常的音程混在一起
const PURE = [1, 6 / 5, 5 / 4, 4 / 3, 3 / 2, 8 / 5, 5 / 3, 2]
const WOLF_CENTS = 30

function is5Limit(x) {
  for (let n of toFraction(x)) {
    for (const p of [2, 3, 5]) while (n % p === 0) n /= p
    if (n !== 1) return false
  }
  return true
}

// 两个音之间的音程是不是狼音程；是的话返回 { interval, pure, off }（off 是音分，正数表示比纯音程宽）。
// 只看只含质数 2、3、5 的音程：含 7 的（比如 7/5）是转写时有意选的，离纯音程远近另有道理，不归这里管
export function wolfBetween(r1, r2) {
  const iv = octaveReduce(Math.max(r1, r2) / Math.min(r1, r2))
  if (!is5Limit(iv)) return null
  for (const p of PURE) {
    const off = cents(iv / p)
    if (Math.abs(off) < 0.5) return null
    if (Math.abs(off) < WOLF_CENTS) return { interval: iv, pure: p, off }
  }
  return null
}

// 判断重叠时的容差（秒）。音符开头取整到采样点，会比乐谱上的时间早不到 1/44100 秒，
// 容差太小的话，前一个音刚好结束也会被算成重叠
const EPS = 1e-3

// 和 target 同时发声的音：两个音的“听得见”的时间段有重叠，并且不是它自己。
// 时间段 [t0, t1] 由 loadPiece 算好：分解和弦里前面的音还在响，所以不能只看乐谱上的时值
export function overlapping(notes, target) {
  return notes.filter((n) => n !== target && n.t0 < target.t1 - EPS && n.t1 > target.t0 + EPS)
}

// 两个音在乐谱时值上就重叠（同时按着），不算余音
export function heldTogether(a, b) {
  return a.t0 < b.t0 + b.dur - EPS && a.t0 + a.dur > b.t0 + EPS
}

// 假设 target 改成比例 ratio，列出它和同时发声的音构成的狼音程，同一个音高只算一次。
// held 表示两个音在乐谱时值上就重叠（同时按着）；否则只是前面的音的余音还在响，
// 旋律走得快时余音容易把经过音也算进来，所以界面上只拿 held 的判对错，其余的只作参考
export function wolvesFor(notes, target, ratio) {
  const byPitch = new Map()
  for (const n of overlapping(notes, target)) {
    const w = wolfBetween(ratio, n.ratio)
    if (!w) continue
    const held = heldTogether(n, target)
    const key = fmtRatio(n.ratio)
    const old = byPitch.get(key)
    if (!old || (held && !old.held)) byPitch.set(key, { ...w, with: n.ratio, held })
  }
  return [...byPitch.values()].sort((a, b) => b.held - a.held || a.with - b.with)
}

// ---------- 太复杂的比例 ----------

// 音程有多复杂：两个音的实际比例（不移八度，2 也是比例的一部分）化成最简分数 p/q，看 p × q。
// 超过 COMPLEX_LIMIT 就算太复杂。常用的纯音程大多不超过 240（16/15），狼音程大多远远超过
// （27/16 是 432，40/27 是 1080，81/80 是 6480），所以狼音程只是“太复杂”的一种。
// 例外：两个音隔得远时，狼音程会被乘进来的 2 约小，比如狼四度 27/20 高两个八度是 27/5，只有 135，不会被标出来。
// 可视化只标相邻两个音，这种隔得远的一对本来就很少显示。300 这条线是按 5 首示例的统计定的，不是哪里查来的标准
export const COMPLEX_LIMIT = 300

export function tooComplex(r1, r2) {
  const interval = Math.max(r1, r2) / Math.min(r1, r2)
  const [p, q] = toFraction(interval)
  if (p * q <= COMPLEX_LIMIT) return null
  return { interval, nd: p * q, wolf: wolfBetween(r1, r2) } // wolf：离某个纯音程不到 30 音分时，附上差多少
}

// 假设 target 改成比例 ratio，列出它和同时发声的音之间太复杂的比例，同一个音高只算一次；held 的意思同 wolvesFor
export function complexFor(notes, target, ratio) {
  const byPitch = new Map()
  for (const n of overlapping(notes, target)) {
    const c = tooComplex(ratio, n.ratio)
    if (!c) continue
    const held = heldTogether(n, target)
    const key = fmtRatio(n.ratio)
    const old = byPitch.get(key)
    if (!old || (held && !old.held)) byPitch.set(key, { ...c, with: n.ratio, held })
  }
  return [...byPitch.values()].sort((a, b) => b.held - a.held || a.with - b.with)
}

// ---------- 曲子和片段 ----------

// 给每个音算出听得见的时间段 [t0, t1]（秒）：至少是乐谱上的时值；之后按 decay_per_second 衰减，
// 响度还剩开头的 1/4 以上都算在响（不超过引擎实际渲染的长度）。可视化也用它
export function withAudibleSpan(notes, decayPerSec = 0.02) {
  const ring = decayPerSec < 1 ? Math.log(0.25) / Math.log(decayPerSec) : Infinity
  return notes.map((n) => {
    const t0 = n.start / SR
    return { ...n, t0, t1: t0 + Math.max(n.dur, Math.min(n.nSamp / SR, ring)) }
  })
}

// 预处理一首曲子：跑一遍乐谱代码，拿到变量和音符表。demo 是 { id, name, code }。
// 乐谱里的律制切换标记一开始就去掉，整首按纯律：去掉标记后 item 的编号会变，后面换音要和这里用同一份 song
export function loadPiece(demo) {
  const vars = forceTuning(runUserCode(demo.code), null)
  const notes = withAudibleSpan(planScore(vars), vars.decay_per_second ?? 0.02)
  let end = 0
  for (const n of notes) end = Math.max(end, n.t0 + n.dur)
  return { demo, vars, notes, end }
}

// 切出所有长度为 beats 拍、从小节线开始的片段 [起点秒, 终点秒]。
// 一小节几拍看乐谱里的 beats_per_bar（默认 4），bar_offset 是弱起的拍数（第一个完整小节从第几拍开始）
export function barWindows(pc, beats) {
  const beat = pc.vars.beat_duration ?? 0.144
  const barLen = (pc.vars.beats_per_bar ?? 4) * beat
  const off = (pc.vars.bar_offset ?? 0) * beat
  const len = beats * beat
  const out = []
  for (let t = off; t + len <= pc.end + EPS; t += barLen) out.push([t, t + len])
  if (!out.length) out.push([0, Math.min(pc.end, len)]) // 整首比片段还短
  return out
}

// 片段里听得到的音：在片段里开始的，加上开始得早、乐谱时值跨进片段的（引擎从片段开头接着放，不重新起音，
// 见 engine.js 的 renderScore）。出题、判分、复杂度都只看这些音，和实际放出来的一致
export const notesIn = (notes, win) => notes.filter((n) => n.t0 < win[1] - EPS && n.t0 + n.dur > win[0] + EPS)
// 进度条上的位置（秒，从片段开头算）。跨进片段的音开始得比片段早，画在最左边
const markAt = (n, win) => Math.max(0, n.t0 - win[0])
const octaveOf = (r) => r / octaveReduce(r)
const sameClass = (a, b) => Math.abs(cents(octaveReduce(a) / octaveReduce(b))) < 0.5
const inGroup = (r, group) => group.some((g) => sameClass(r, g))

// 拷贝一份 song，把 notes 里的每个音换成 fn(音) 给的比例（和弦里只换那一个音）
export function replaceNotes(song, notes, fn) {
  const s = song.map((part) => part.slice())
  for (const n of notes) {
    const it = s[n.part][n.item]
    if (Array.isArray(it)) {
      const c = it.slice()
      c[n.k] = fn(n)
      s[n.part][n.item] = c
    } else {
      s[n.part][n.item] = fn(n)
    }
  }
  return s
}

const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length)]

function shuffle(arr, rnd) {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// 随机挑曲子和片段（beats 拍长），直到 tryOne 出得了题（返回非空），最多试 tries 次。出不了返回 null
function search(pieces, beats, rnd, tryOne, tries = 120) {
  if (!pieces.length) return null
  for (let i = 0; i < tries; i++) {
    const pc = pick(pieces, rnd)
    const win = pick(barWindows(pc, beats), rnd)
    const q = tryOne(pc, win)
    if (q) return { piece: pc, clip: win, ...q }
  }
  return null
}

// 一组音在转写里各写成什么、各几次，比如 ['9/8 ×3', '10/9 ×1']（怎么拼接交给界面，中英文的逗号不一样）
function writtenAs(notes) {
  const m = new Map()
  for (const n of notes) {
    const k = fmtRatio(octaveReduce(n.ratio))
    m.set(k, (m.get(k) || 0) + 1)
  }
  return [...m].map(([k, v]) => k + ' ×' + v)
}

// 聚焦用的和弦：目标音（换成 ratio）加上和它同时在响的音（notes 是片段里的音），每个都拉长成 sec 秒，衰减放慢，好听出拍
export function focusVars(pc, notes, target, ratio, sec = 3) {
  const beat = pc.vars.beat_duration ?? 0.144
  const others = overlapping(notes, target).filter((n) => !sameClass(n.ratio, target.ratio))
  const ratios = [...new Set([ratio, ...others.map((n) => n.ratio)])]
  return {
    ...pc.vars,
    song: ratios.map((r) => [[sec / beat], r]),
    decay_per_second: 0.5,
    decay_beats: 0.3 / beat,
    final_fade_notes: 0,
    accent: false,
  }
}

// ---------- 题型一：纯律还是 N 平均律 ----------

export function makeEdo(pieces, beats, edos, rnd = Math.random) {
  return search(pieces, beats, rnd, (pc, win) => {
    // 只有主音和它的八度时，两个版本完全一样，出不了题（片段很短时会碰到）
    if (!notesIn(pc.notes, win).some((n) => !sameClass(n.ratio, 1))) return null
    const edo = pick(edos, rnd)
    const jiFirst = rnd() < 0.5
    const ji = pc.vars
    const et = forceTuning(pc.vars, edo)
    return { type: 'edo', edo, options: jiFirst ? [ji, et] : [et, ji], answer: jiFirst ? 0 : 1 }
  })
}

// ---------- 题型二到四：辨认谜题版用的是哪个比例 ----------

// 每组候选是同一个音级的几种写法（相对主音）。match 是哪些写法的音可以拿来出题（默认就是候选本身）：
// 三全音两种题都从写成 7/5、45/32、25/18 的音里出，只是候选不同。7/5 和 45/32 只差 7.7 音分，很难听出来。
// seventh 只在属音 3/2 同时在响时出，那时四级音的三种写法 4/3、27/20、21/16 正好是属七和弦（根音 3/2）的七音 16/9、9/5、7/4
const TRITONES = [7 / 5, 45 / 32, 25 / 18]
export const ID_TYPES = {
  second: { group: [9 / 8, 10 / 9] },
  tritone25: { group: [7 / 5, 25 / 18], match: TRITONES },
  tritone45: { group: [7 / 5, 45 / 32], match: TRITONES },
  seventh: {
    group: [4 / 3, 27 / 20, 21 / 16],
    asSeventh: { [fmtRatio(4 / 3)]: '16/9', [fmtRatio(27 / 20)]: '9/5', [fmtRatio(21 / 16)]: '7/4' },
    needs: (notes, n) => overlapping(notes, n).some((m) => sameClass(m.ratio, 3 / 2)),
  },
}

// 片段里属于这一组的音全部换成同一个候选（各自保留八度），出几个版本；随机挑一个当谜题版。
// 有 needs 的题型（属七）只换满足条件的音：不和 3/2 同时响的四级音不在属七和弦里，保持转写原样
export function makeIdentify(pieces, beats, type, rnd = Math.random) {
  const spec = ID_TYPES[type]
  return search(pieces, beats, rnd, (pc, win) => {
    const inWin = notesIn(pc.notes, win)
    const match = spec.match ?? spec.group
    const members = inWin.filter((n) => inGroup(n.ratio, match) && (!spec.needs || spec.needs(inWin, n)))
    const targets = members.filter((n) => overlapping(inWin, n).some((m) => !inGroup(m.ratio, match)))
    if (!targets.length) return null
    const target = pick(targets, rnd)
    const others = inWin.filter((n) => !members.includes(n))
    const options = spec.group.map((g) => {
      return {
        ratio: g,
        label: fmtRatio(g),
        aboveG: spec.asSeventh ? spec.asSeventh[fmtRatio(g)] : null, // 属七题：这个音相对属音 3/2 是几（16/9、9/5、7/4）
        vars: { ...pc.vars, song: replaceNotes(pc.vars.song, members, (n) => g * octaveOf(n.ratio)) },
        focus: focusVars(pc, inWin, target, g * octaveOf(target.ratio)),
        issues: complexFor([...others, target], target, g * octaveOf(target.ratio)),
      }
    })
    return {
      type,
      target,
      marks: members.map((n) => markAt(n, win)),
      targetMark: markAt(target, win), // 聚焦放的是这一处的和弦，进度条上加粗
      written: writtenAs(members),
      options,
      answer: Math.floor(rnd() * options.length),
    }
  })
}

// ---------- 题型五：共同音有没有挪 ----------

// 片段里挑一个出现至少 3 次、横跨片段一半以上的音级。一版全部写成第一次出现时的比例（不挪），
// 另一版从中间往后的都乘或除一个音差 81/80（挪了）。问哪一版没挪
export function makeCommonTone(pieces, beats, rnd = Math.random) {
  return search(pieces, beats, rnd, (pc, win) => {
    const inWin = notesIn(pc.notes, win)
    const byClass = new Map()
    for (const n of inWin) {
      const k = fmtRatio(octaveReduce(n.ratio))
      if (!byClass.has(k)) byClass.set(k, [])
      byClass.get(k).push(n)
    }
    const ok = [...byClass.values()].filter((ns) => {
      const ts = ns.map((n) => Math.max(n.t0, win[0]))
      return ns.length >= 3 && Math.max(...ts) - Math.min(...ts) >= (win[1] - win[0]) / 2
    })
    if (!ok.length) return null
    const members = pick(ok, rnd).sort((a, b) => a.t0 - b.t0)
    const base = octaveReduce(members[0].ratio)
    const mid = (members[0].t0 + members[members.length - 1].t0) / 2
    const comma = rnd() < 0.5 ? 81 / 80 : 80 / 81
    const fixed = { ...pc.vars, song: replaceNotes(pc.vars.song, members, (n) => base * octaveOf(n.ratio)) }
    const moved = { ...pc.vars, song: replaceNotes(pc.vars.song, members, (n) => base * octaveOf(n.ratio) * (n.t0 >= mid ? comma : 1)) }
    const fixedFirst = rnd() < 0.5
    const marks = members.filter((n) => n.t0 >= mid).map((n) => markAt(n, win))
    return {
      type: 'common',
      note: fmtRatio(base),
      comma,
      marks, // 有一版挪了的位置（进度条上画红线）
      sameMarks: members.filter((n) => n.t0 < mid).map((n) => markAt(n, win)), // 两版一样的位置（画灰线）
      moveAt: marks[0], // 第一个被挪的音，不是中点：中点那一刻不一定有音
      written: writtenAs(members),
      options: fixedFirst ? [fixed, moved] : [moved, fixed],
      answer: fixedFirst ? 0 : 1,
    }
  })
}

// ---------- 题型六：标注题 ----------

// 按 12 平均律的半音分组时，一个八度取 [-50 音分, 1150 音分)，不是 [1, 2)：
// 35/18、63/32 这种接近 2 的比例取整是主音，要当成比 1 略低的 35/36、63/64，换上去才不会高将近一个八度
const ST_TOP = 2 ** (11.5 / 12)
export const stReduce = (r) => { const x = octaveReduce(r); return x >= ST_TOP ? x / 2 : x }
const stOctave = (r) => r / stReduce(r)
export const semitoneOf = (r) => Math.round(12 * Math.log2(stReduce(r))) || 0 // || 0：把 -0 变成 0

// 每个音级（12 平均律里的一个半音）可以填的候选：只含质数 2、3、5、7、分子分母都不超过 256 的比例，
// 按 p × q 从小到大取前几个。用来找“最简单的写法”
const CANDIDATES = (() => {
  const by = Array.from({ length: 12 }, () => [])
  const smooth = (n) => { for (const p of [2, 3, 5, 7]) while (n % p === 0) n /= p; return n === 1 }
  for (let q = 1; q <= 256; q++) {
    if (!smooth(q)) continue
    for (let p = q; p < 2 * q; p++) {
      if (!smooth(p)) continue
      let a = p, b = q
      while (b) [a, b] = [b, a % b]
      if (a !== 1) continue
      const r = stReduce(p / q)
      by[semitoneOf(r)].push(r)
    }
  }
  return by.map((rs) => rs.sort((x, y) => { const [a, b] = toFraction(x), [c, d] = toFraction(y); return a * b - c * d }).slice(0, 6))
})()

// 片段里和标注的音有关的音对（同时在响）的复杂度合计：实际比例的 log2(p × q)。
// choice[i] 是第 i 个标注音级填的比例（用 stReduce 移到一个八度里），片段里这个音级的每个音都按它换（保留八度）；
// choice 为 null 时不换，按转写里每个音实际的写法算
export function labelScore(q, choice) {
  const map = new Map()
  q.slots.forEach((s, i) => s.members.forEach((n) => map.set(n, choice ? choice[i] * stOctave(n.ratio) : n.ratio)))
  const ns = notesIn(q.piece.notes, q.clip)
  let sum = 0
  for (let i = 0; i < ns.length; i++) {
    for (let j = i + 1; j < ns.length; j++) {
      const a = ns[i], b = ns[j]
      if (!map.has(a) && !map.has(b)) continue
      if (!(a.t0 < b.t1 - EPS && b.t0 < a.t1 - EPS)) continue
      const ra = map.get(a) ?? a.ratio
      const rb = map.get(b) ?? b.ratio
      const [p, r] = toFraction(Math.max(ra, rb) / Math.min(ra, rb))
      sum += Math.log2(p * r)
    }
  }
  return sum
}

export function labelVars(q, choice) {
  const map = new Map()
  q.slots.forEach((s, i) => s.members.forEach((n) => map.set(n, choice[i] * stOctave(n.ratio))))
  return { ...q.piece.vars, song: replaceNotes(q.piece.vars.song, [...map.keys()], (n) => map.get(n)) }
}

// 挑 k 个音级让用户填（优先挑 9/8 和 10/9 这种有歧义的），算出转写的复杂度和所有候选组合里最简单的
export function makeLabel(pieces, beats, rnd = Math.random, k = 3) {
  const AMBIG = [9 / 8, 10 / 9, 4 / 3, 27 / 20, 5 / 3, 27 / 16, 6 / 5, 32 / 27, 16 / 9, 9 / 5, 7 / 4, 7 / 5, 45 / 32, 25 / 18]
  return search(pieces, beats, rnd, (pc, win) => {
    const inWin = notesIn(pc.notes, win)
    const byClass = new Map()
    for (const n of inWin) {
      if (!overlapping(inWin, n).length) continue
      const st = semitoneOf(n.ratio)
      if (!byClass.has(st)) byClass.set(st, [])
      byClass.get(st).push(n)
    }
    if (byClass.size < 2) return null
    const keys = shuffle([...byClass.keys()], rnd)
      .sort((a, b) => byClass.get(b).some((n) => inGroup(n.ratio, AMBIG)) - byClass.get(a).some((n) => inGroup(n.ratio, AMBIG)))
      .slice(0, k)
    // 用片段里所有这个半音的音（包括没有同时在响的），这样换的时候不会只换一部分
    const slots = keys.sort((a, b) => a - b).map((st) => {
      const members = inWin.filter((n) => semitoneOf(n.ratio) === st)
      return { semitone: st, members, written: writtenAs(members), candidates: CANDIDATES[st] }
    })
    const q = { type: 'label', piece: pc, clip: win, slots }
    // 最简单：所有候选组合都试一遍（3 个音级、每个 6 个候选，216 种）
    let best = null
    const walk = (i, cur) => {
      if (i === slots.length) {
        const v = labelScore(q, cur)
        if (!best || v < best.score - 1e-9) best = { score: v, choice: cur.slice() }
        return
      }
      for (const c of slots[i].candidates) { cur.push(c); walk(i + 1, cur); cur.pop() }
    }
    walk(0, [])
    return { type: 'label', slots, originalScore: labelScore(q, null), best,
      marks: slots.flatMap((s) => s.members.map((n) => markAt(n, win))) }
  })
}

// 用户填的比例：先化成分数、用 stReduce 移到一个八度里；取整到 12 平均律必须是原来的半音
export function parseRatio(text) {
  const m = String(text).trim().match(/^(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?$/)
  if (!m) return null
  const v = m[2] ? +m[1] / +m[2] : +m[1]
  return v > 0 && isFinite(v) ? stReduce(v) : null
}
