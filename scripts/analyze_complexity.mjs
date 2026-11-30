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
      const kind = heldTogether(m, n) ? 'held' : 'ringing'
      if (!partners.has(key) || kind === 'held') partners.set(key, { ratio: m.ratio, kind })
    }
    for (const m of neighbors(pc, n)) {
      if (isSecond(m)) continue
      const key = fmtRatio(m.ratio)
      if (!partners.has(key)) partners.set(key, { ratio: m.ratio, kind: 'melodic' })
    }
    const pairs = [...partners.values()].map((p) => {
      const i9 = NINE * oct / p.ratio
      const i10 = TEN * oct / p.ratio
      return {
        ...p, i9, i10,
        d: complexity(i10) - complexity(i9), // positive: this interval gets more complex with 10/9
        wolf9: p.kind !== 'melodic' && !!wolfBetween(NINE * oct, p.ratio),
        wolf10: p.kind !== 'melodic' && !!wolfBetween(TEN * oct, p.ratio),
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
      pairs, near9, near10, dHeld: sum('held'), dRing: sum('ringing'), dMel: sum('melodic'),
    })
  }
}

const EPS = 1e-9
const f1 = (x) => (x > 0 ? '+' : '') + x.toFixed(1)
const up = (x) => (x >= 1 ? x : 1 / x)
const pairText = (p) => `${p.kind} ${fmtRatio(p.ratio)}: ${fmtRatio(up(p.i9))} to ${fmtRatio(up(p.i10))} (${f1(p.d)})${p.wolf9 ? ' [9/8 wolf]' : ''}${p.wolf10 ? ' [10/9 wolf]' : ''}`

// Three comparisons, each sorted into a few categories
for (const r of rows) {
  const ds = r.pairs.map((p) => p.d)
  r.dom = !ds.some((d) => Math.abs(d) > EPS) ? 'nothing to compare'
    : ds.every((d) => d <= EPS) ? '10/9 no more complex with every note'
    : ds.every((d) => d >= -EPS) ? '9/8 no more complex with every note'
    : 'mixed'
  const n9 = r.pairs.filter((p) => p.wolf9).length
  const n10 = r.pairs.filter((p) => p.wolf10).length
  r.wolf = n9 && !n10 ? 'only 9/8 has wolves' : n10 && !n9 ? 'only 10/9 has wolves' : n9 ? 'both have wolves' : 'neither has wolves'
  r.total = r.dHeld + r.dRing + r.dMel
  r.simpler = r.total < -EPS ? '10/9' : r.total > EPS ? '9/8' : 'tie'
}

console.log('# Second degree as 9/8 or 10/9: which has wolf intervals, which ratios are simpler\n')
console.log('Generated by scripts/analyze_complexity.mjs.\n')
console.log('- Complexity: reduce the actual ratio of two notes (no octave reduction) to lowest terms p/q and take log2(p*q); smaller is simpler. Examples: 3/2 is 2.6, 5/4 is 4.3, 6/5 is 4.9, 32/27 is 9.8, 40/27 is 10.1.')
console.log('- Nearby notes: held (overlapping written durations), ringing (an earlier note still above 1/4 loudness), melodic (the previous and next note in the same part). Nearby notes that are themselves second degrees are not compared, which amounts to assuming the Ds at the same spot change together.')
console.log('- Wolf interval: an interval with only primes 2, 3 and 5 that is within 30 cents of a pure interval (1, 6/5, 5/4, 4/3, 3/2, 8/5, 5/3, 2) but not equal to it. Melodic intervals are not checked for wolves.')
console.log('- d = complexity with 10/9 minus complexity with 9/8; negative means 10/9 is simpler. Intervals in the tables are actual ratios (larger over smaller).')
console.log('- "Ds within 2 s": how many other second degrees nearby are written as 9/8 and as 10/9. They are not part of the comparison above; if the spelling changes here but not for the nearby Ds, the same pitch moves by a syntonic comma (81/80) as the chords alternate.\n')

const doms = ['10/9 no more complex with every note', 'mixed', '9/8 no more complex with every note', 'nothing to compare']
const wolves = ['only 9/8 has wolves', 'both have wolves', 'neither has wolves', 'only 10/9 has wolves']
console.log('## Summary (all pieces)\n')
console.log(`${rows.length} second degrees in total.\n`)
console.log('| No more complex with every note | Wolves | Count | 10/9 simpler in total | 9/8 simpler in total | Transcription chose 9/8 | Transcription chose 10/9 |')
console.log('|---|---|---|---|---|---|---|')
for (const d of doms) for (const w of wolves) {
  const rs = rows.filter((r) => r.dom === d && r.wolf === w)
  if (!rs.length) continue
  const c = (f) => rs.filter(f).length
  console.log(`| ${d} | ${w} | ${rs.length} | ${c((r) => r.simpler === '10/9')} | ${c((r) => r.simpler === '9/8')} | ${c((r) => r.chose === '9/8')} | ${c((r) => r.chose === '10/9')} |`)
}

console.log('\n## By piece\n')
console.log('| Piece | 10/9 no more complex with every note (chose 9/8 / chose 10/9) | Mixed | 9/8 no more complex with every note | Nothing to compare |')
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
    console.log('(none)')
    return
  }
  console.log('| Piece | Line | Time | Part | Written | Ds within 2 s (9/8 / 10/9) | Wolves | Total d | Nearby notes: interval with 9/8 to interval with 10/9 (d) |')
  console.log('|---|---|---|---|---|---|---|---|---|')
  const seen = new Set()
  for (const r of rs) {
    const key = [r.piece, r.line, r.part, r.written, r.pairs.map((p) => p.kind + fmtRatio(p.ratio)).join()].join('|')
    if (seen.has(key)) continue
    seen.add(key)
    console.log(`| ${r.piece} | ${r.line} | ${r.t.toFixed(1)}s | ${r.part} | ${r.written}${mark(r) ? ' (!)' : ''} | ${r.near9} / ${r.near10} | ${r.wolf} | ${f1(r.total)} | ${r.pairs.map(pairText).join('; ')} |`)
  }
}
table('1. With 10/9, no ratio with any nearby note gets more complex', '(!): the transcription chose 9/8.',
  rows.filter((r) => r.dom === doms[0]), (r) => r.chose === '9/8')
table('2. 10/9 removes a wolf, but other intervals get more complex', 'Rows where 10/9 is simpler in total come first, then rows where 9/8 is. (!): the transcription did not choose the one that is simpler in total.',
  rows.filter((r) => r.dom === 'mixed' && r.pairs.some((p) => p.wolf9 && !p.wolf10))
    .sort((a, b) => a.total - b.total),
  (r) => r.simpler !== 'tie' && r.simpler !== r.chose)
table('3. With 9/8, no ratio with any nearby note is more complex (10/9 only makes it worse)', '(!): the transcription chose 10/9.',
  rows.filter((r) => r.dom === doms[2]), (r) => r.chose === '10/9')
table('4. Other mixed cases (10/9 does not remove a wolf, or neither has one)', '(!): the transcription did not choose the one that is simpler in total.',
  rows.filter((r) => r.dom === 'mixed' && !r.pairs.some((p) => p.wolf9 && !p.wolf10)),
  (r) => r.simpler !== 'tie' && r.simpler !== r.chose)

// Guess the choice in the transcription with "whichever is simpler in total" and see how often it is right
console.log('\n## Predicting the choice in the transcription from total complexity\n')
console.log('| Piece | Right | Wrong | Tie |')
console.log('|---|---|---|---|')
for (const p of [...new Set(rows.map((r) => r.piece)), 'Total']) {
  const rs = p === 'Total' ? rows : rows.filter((r) => r.piece === p)
  const ok = rs.filter((r) => r.simpler === r.chose).length
  const tie = rs.filter((r) => r.simpler === 'tie').length
  console.log(`| ${p} | ${ok} | ${rs.length - ok - tie} | ${tie} |`)
}
