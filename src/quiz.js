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

// ---------- 曲子 ----------

// 给每个音算出听得见的时间段 [t0, t1]（秒）：至少是乐谱上的时值；之后按 decay_per_second 衰减，
// 响度还剩开头的 1/4 以上都算在响（不超过引擎实际渲染的长度）。可视化也用它
export function withAudibleSpan(notes, decayPerSec = 0.02) {
  const ring = decayPerSec < 1 ? Math.log(0.25) / Math.log(decayPerSec) : Infinity
  return notes.map((n) => {
    const t0 = n.start / SR
    return { ...n, t0, t1: t0 + Math.max(n.dur, Math.min(n.nSamp / SR, ring)) }
  })
}

// 预处理一首示例：跑一遍乐谱代码，拿到变量和音符表。
// 乐谱里的律制切换标记一开始就去掉，整首按纯律：去掉标记后 item 的编号会变，后面换音要和这里用同一份 song
export function loadPiece(demo) {
  const vars = forceTuning(runUserCode(demo.code), null)
  const notes = withAudibleSpan(planScore(vars), vars.decay_per_second ?? 0.02)
  let end = 0
  for (const n of notes) end = Math.max(end, n.t0 + n.dur)
  return { demo, vars, notes, end }
}

// 拷贝一份 song，把 target 那个音换成 ratio（只改这一个音，和弦里的其他音不动）
export function replaceNote(song, target, ratio) {
  const s = song.map((part) => part.slice())
  const it = s[target.part][target.item]
  if (Array.isArray(it)) {
    const c = it.slice()
    c[target.k] = ratio
    s[target.part][target.item] = c
  } else {
    s[target.part][target.item] = ratio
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

// ---------- 第一级：哪个是纯律 ----------

// 从一个音符的开头起截 len 秒，两边分别用纯律和 12 平均律渲染，顺序随机
export function makeLevel1(pieces, rnd = Math.random, len = 6) {
  const pc = pick(pieces, rnd)
  const starts = [...new Set(pc.notes.map((n) => n.start / SR))].filter((t) => t + len <= pc.end)
  const t0 = starts.length ? pick(starts, rnd) : 0
  const ji = pc.vars
  const et = forceTuning(pc.vars, 12)
  const jiFirst = rnd() < 0.5
  return {
    level: 1,
    piece: pc,
    clip: [t0, t0 + len],
    options: jiFirst ? [ji, et] : [et, ji],
    answer: jiFirst ? 0 : 1,
  }
}

// ---------- 第二级：这里该填哪个比例 ----------

// 同一个音级相差一个音差（81/80）的几种写法；属七和弦的七音另加 7/4。
// 曲子里的音（移到一个八度里）出现在某一组里，就能出这道题
export const GROUPS = [
  [9 / 8, 10 / 9],
  [4 / 3, 27 / 20],
  [5 / 3, 27 / 16],
  [6 / 5, 32 / 27],
  [16 / 9, 9 / 5, 7 / 4],
]

function groupOf(ratio) {
  const r = octaveReduce(ratio)
  return GROUPS.find((g) => g.some((x) => Math.abs(cents(x / r)) < 0.5))
}

// 可以出题的音：属于某一组，并且至少有一个音和它同时发声（不然没有比例可比）
export function level2Targets(piece) {
  return piece.notes.filter((n) => groupOf(n.ratio) && overlapping(piece.notes, n).length > 0)
}

// 先随机挑曲子再挑音：直接从所有音里挑的话，音最多的 C 小调前奏曲会占一大半题目
export function makeLevel2(pieces, rnd = Math.random) {
  const pool = pieces.map((pc) => [pc, level2Targets(pc)]).filter(([, ts]) => ts.length)
  if (!pool.length) return null
  const [pc, targets] = pick(pool, rnd)
  const target = pick(targets, rnd)
  const octave = target.ratio / octaveReduce(target.ratio)
  const cands = shuffle(groupOf(target.ratio), rnd).map((g) => {
    const ratio = g * octave
    return {
      ratio,
      label: fmtRatio(g),
      vars: { ...pc.vars, song: replaceNote(pc.vars.song, target, ratio) },
      issues: complexFor(pc.notes, target, ratio),
      original: Math.abs(cents(ratio / target.ratio)) < 0.5,
    }
  })
  // 片段从同时发声的音里最早的那个往前 1.5 秒左右开始（对齐到某个音符的开头），到目标音结束后 2.5 秒
  const tTarget = target.start / SR
  const first = Math.min(tTarget, ...overlapping(pc.notes, target).map((n) => n.start / SR))
  const starts = pc.notes.map((n) => n.start / SR).filter((t) => t >= first - 1.5 && t <= first)
  const t0 = Math.min(...starts)
  return {
    level: 2,
    piece: pc,
    target,
    clip: [t0, tTarget + target.dur + 2.5],
    targetAt: tTarget - t0,
    options: cands,
    // 有同时按着的音就只拿和同按的音的比例判对错；没有（比如一个声部的分解和弦）就拿余音判
    byHeld: overlapping(pc.notes, target).some((n) => heldTogether(n, target)),
  }
}
