// For every second degree written as 9/8 or 10/9, compare the two spellings: which has wolf intervals, which is simpler in total with the nearby notes, and whether one is no more complex with every nearby note.
// Checks whether, and how often, switching to 10/9 removes a wolf but makes other intervals more complex.
// Usage: node scripts/analyze_complexity.mjs > analysis/second-degree-complexity.md
//
// Simplicity: reduce the actual ratio of two notes (no octave reduction, the 2s count) to lowest terms p/q and take log2(p*q); smaller is simpler (Tenney height).
// This is the same p*q the practice page and the visualization use for "too complex". Examples: 3/2 is 2.58, 6/5 is 4.91, 32/27 is 9.75, 40/27 is 10.08.
// Each second degree is compared with three kinds of notes: held together, ringing (defined as in quiz.js), and its melodic neighbors (the previous and next note in the same part).
// Partners that are themselves second degrees are skipped: changing only this D and not the other D would add an 81/80 between them and bias the result toward the original choice.
// This amounts to assuming the Ds at the same spot change together. Places where two parts spell D differently show up in the output of analyze_second.mjs
import { readFileSync, readdirSync } from 'node:fs'
import { songLocations } from '../src/engine.js'
import { loadPiece, overlapping, heldTogether, wolfBetween, octaveReduce, cents, fmtRatio, toFraction } from '../src/quiz.js'

const NINE = 9 / 8
const TEN = 10 / 9
const same = (a, b) => Math.abs(cents(a / b)) < 0.5

export function complexity(x) {
  const [p, q] = toFraction(x >= 1 ? x : 1 / x)
  return Math.log2(p * q)
}

// Melodic neighbors: the previous and next note in the same part by start time (for a chord, the whole chord)
function neighbors(pc, n) {
  const mine = pc.notes.filter((m) => m.part === n.part && m.item !== n.item)
  const prevT = Math.max(...mine.filter((m) => m.t0 < n.t0 - 1e-6).map((m) => m.t0))
  const nextT = Math.min(...mine.filter((m) => m.t0 > n.t0 + 1e-6).map((m) => m.t0))
  return mine.filter((m) => m.t0 === prevT || m.t0 === nextT)
}

const dir = new URL('../src/scores/', import.meta.url)
const files = readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'twinkle_template.js')
const rows = []
for (const f of files) {
  const code = readFileSync(new URL(f, dir), 'utf8')
  const pc = loadPiece({ id: f.slice(0, -3), code })
  const locs = songLocations(code)
  for (const n of pc.notes) {
    const r = octaveReduce(n.ratio)
    if (!same(r, NINE) && !same(r, TEN)) continue
    const oct = n.ratio / r
    const ov = overlapping(pc.notes, n)
    // One per pitch; held together wins over ringing
    const partners = new Map()
    const isSecond = (m) => same(octaveReduce(m.ratio), NINE) || same(octaveReduce(m.ratio), TEN)
    for (const m of ov) {
      if (isSecond(m)) continue
      const key = fmtRatio(m.ratio)
      const kind = heldTogether(m, n) ? '同按' : '余音'
      if (!partners.has(key) || kind === '同按') partners.set(key, { ratio: m.ratio, kind })
    }
    for (const m of neighbors(pc, n)) {
      if (isSecond(m)) continue
      const key = fmtRatio(m.ratio)
      if (!partners.has(key)) partners.set(key, { ratio: m.ratio, kind: '旋律' })
    }
    const pairs = [...partners.values()].map((p) => {
      const i9 = NINE * oct / p.ratio
      const i10 = TEN * oct / p.ratio
      return {
        ...p, i9, i10,
        d: complexity(i10) - complexity(i9), // positive: this interval gets more complex with 10/9
        wolf9: p.kind !== '旋律' && !!wolfBetween(NINE * oct, p.ratio),
        wolf10: p.kind !== '旋律' && !!wolfBetween(TEN * oct, p.ratio),
      }
    })
    // How the other second degrees within 2 seconds are written. They are not part of the comparison above, but changing the spelling makes the same D move by a comma as the chords alternate
    const nearD = pc.notes.filter((m) => m !== n && isSecond(m) && Math.abs(m.t0 - n.t0) <= 2)
    const near9 = nearD.filter((m) => same(octaveReduce(m.ratio), NINE)).length
    const near10 = nearD.length - near9
    const sum = (k) => pairs.filter((p) => p.kind === k).reduce((s, p) => s + p.d, 0)
    const r0 = locs?.[n.part]?.[n.item]
    rows.push({
      piece: pc.demo.id, line: r0 ? code.slice(0, r0[0]).split('\n').length : '?',
      t: n.t0, part: n.part + 1, written: fmtRatio(n.ratio), chose: same(r, NINE) ? '9/8' : '10/9',
      pairs, near9, near10, dHeld: sum('同按'), dRing: sum('余音'), dMel: sum('旋律'),
    })
  }
}

const EPS = 1e-9
const f1 = (x) => (x > 0 ? '+' : '') + x.toFixed(1)
const up = (x) => (x >= 1 ? x : 1 / x)
const pairText = (p) => `${p.kind} ${fmtRatio(p.ratio)}：${fmtRatio(up(p.i9))}→${fmtRatio(up(p.i10))}（${f1(p.d)}）${p.wolf9 ? '［9/8 狼］' : ''}${p.wolf10 ? '［10/9 狼］' : ''}`

// Three comparisons, each sorted into a few categories
for (const r of rows) {
  const ds = r.pairs.map((p) => p.d)
  r.dom = !ds.some((d) => Math.abs(d) > EPS) ? '没有可比的音'
    : ds.every((d) => d <= EPS) ? '10/9 对每个音都不更复杂'
    : ds.every((d) => d >= -EPS) ? '9/8 对每个音都不更复杂'
    : '互有胜负'
  const n9 = r.pairs.filter((p) => p.wolf9).length
  const n10 = r.pairs.filter((p) => p.wolf10).length
  r.wolf = n9 && !n10 ? '只有 9/8 有狼' : n10 && !n9 ? '只有 10/9 有狼' : n9 ? '都有狼' : '都没有狼'
  r.total = r.dHeld + r.dRing + r.dMel
  r.simpler = r.total < -EPS ? '10/9' : r.total > EPS ? '9/8' : '一样'
}

console.log('# 二级音写 9/8 还是 10/9：谁有狼音程、谁的比例更简单\n')
console.log('由 scripts/analyze_complexity.mjs 生成。\n')
console.log('- 复杂度：两个音的实际比例（不移八度）写成最简分数 p/q，取 log2(p×q)，越小越简单。例：3/2 是 2.6，5/4 是 4.3，6/5 是 4.9，32/27 是 9.8，40/27 是 10.1。')
console.log('- 附近的音：同按（乐谱时值重叠）、余音（前面的音还剩 1/4 以上响度）、旋律（同一声部紧挨着的前后两个音）。附近的音本身也是二级音的不比，等于假设同一处的 D 一起改。')
console.log('- 狼音程：只含 2、3、5 的音程，离纯音程（1、6/5、5/4、4/3、3/2、8/5、5/3、2）不到 30 音分又不相等。旋律音程不查狼。')
console.log('- Δ = 写成 10/9 的复杂度 − 写成 9/8 的复杂度，负数表示 10/9 更简单。表里的音程都是实际比例（大的除以小的）。')
console.log('- “前后 2 秒的 D”：附近别的二级音写成 9/8 和 10/9 的个数。上面的比较没算它们；如果这里换了写法而前后的 D 没换，同一个音会在和弦交替时移动一个音差（81/80）。\n')

const doms = ['10/9 对每个音都不更复杂', '互有胜负', '9/8 对每个音都不更复杂', '没有可比的音']
const wolves = ['只有 9/8 有狼', '都有狼', '都没有狼', '只有 10/9 有狼']
console.log('## 总表（全部曲子）\n')
console.log(`二级音一共 ${rows.length} 个。\n`)
console.log('| 谁对每个音都不更复杂 | 谁有狼 | 个数 | 合计 10/9 更简单 | 合计 9/8 更简单 | 转写选 9/8 | 转写选 10/9 |')
console.log('|---|---|---|---|---|---|---|')
for (const d of doms) for (const w of wolves) {
  const rs = rows.filter((r) => r.dom === d && r.wolf === w)
  if (!rs.length) continue
  const c = (f) => rs.filter(f).length
  console.log(`| ${d} | ${w} | ${rs.length} | ${c((r) => r.simpler === '10/9')} | ${c((r) => r.simpler === '9/8')} | ${c((r) => r.chose === '9/8')} | ${c((r) => r.chose === '10/9')} |`)
}

console.log('\n## 分曲子\n')
console.log('| 曲子 | 10/9 对每个音都不更复杂（选 9/8 / 选 10/9） | 互有胜负 | 9/8 对每个音都不更复杂 | 没有可比的音 |')
console.log('|---|---|---|---|---|')
for (const p of [...new Set(rows.map((r) => r.piece))]) {
  const cell = (d) => {
    const rs = rows.filter((r) => r.piece === p && r.dom === d)
    return `${rs.filter((r) => r.chose === '9/8').length} / ${rs.filter((r) => r.chose === '10/9').length}`
  }
  console.log(`| ${p} | ${doms.map(cell).join(' | ')} |`)
}

// Details: rows with the same piece, line, part and set of nearby notes are merged into one; rows where mark returns true get a warning sign
function table(title, note, rs, mark) {
  console.log(`\n## ${title}\n`)
  if (note) console.log(note + '\n')
  if (!rs.length) {
    console.log('（没有）')
    return
  }
  console.log('| 曲子 | 行 | 时间 | 声部 | 原文 | 前后 2 秒的 D（9/8 / 10/9） | 谁有狼 | Δ合计 | 附近各音：9/8 时的音程→10/9 时的音程（Δ） |')
  console.log('|---|---|---|---|---|---|---|---|---|')
  const seen = new Set()
  for (const r of rs) {
    const key = [r.piece, r.line, r.part, r.written, r.pairs.map((p) => p.kind + fmtRatio(p.ratio)).join()].join('|')
    if (seen.has(key)) continue
    seen.add(key)
    console.log(`| ${r.piece} | ${r.line} | ${r.t.toFixed(1)}s | ${r.part} | ${r.written}${mark(r) ? ' ⚠️' : ''} | ${r.near9} / ${r.near10} | ${r.wolf} | ${f1(r.total)} | ${r.pairs.map(pairText).join('；')} |`)
  }
}
table('一、换成 10/9 后，和附近每个音的比例都不更复杂', '⚠️：转写里选的是 9/8。',
  rows.filter((r) => r.dom === doms[0]), (r) => r.chose === '9/8')
table('二、换成 10/9 能消掉狼音程，但有别的音程变复杂', '先列合计 10/9 更简单的，再列合计 9/8 更简单的。⚠️：转写里选的不是合计更简单的那个。',
  rows.filter((r) => r.dom === '互有胜负' && r.pairs.some((p) => p.wolf9 && !p.wolf10))
    .sort((a, b) => a.total - b.total),
  (r) => r.simpler !== '一样' && r.simpler !== r.chose)
table('三、写成 9/8 和附近每个音的比例都不更复杂（换成 10/9 只会变差）', '⚠️：转写里选的是 10/9。',
  rows.filter((r) => r.dom === doms[2]), (r) => r.chose === '10/9')
table('四、其余互有胜负的（10/9 消不掉狼，或者两边都没狼）', '⚠️：转写里选的不是合计更简单的那个。',
  rows.filter((r) => r.dom === '互有胜负' && !r.pairs.some((p) => p.wolf9 && !p.wolf10)),
  (r) => r.simpler !== '一样' && r.simpler !== r.chose)

// Guess the choice in the transcription with "whichever is simpler in total" and see how often it is right
console.log('\n## 用合计复杂度预测转写里的选择\n')
console.log('| 曲子 | 猜对 | 猜错 | 两种一样 |')
console.log('|---|---|---|---|')
for (const p of [...new Set(rows.map((r) => r.piece)), '合计']) {
  const rs = p === '合计' ? rows : rows.filter((r) => r.piece === p)
  const ok = rs.filter((r) => r.simpler === r.chose).length
  const tie = rs.filter((r) => r.simpler === '一样').length
  console.log(`| ${p} | ${ok} | ${rs.length - ok - tie} | ${tie} |`)
}
