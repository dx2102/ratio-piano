// A/B audio for the pattern summary (patterns/README.md). For each pattern, render a short excerpt of a transcription
// as written (A) and with one pitch class spelled differently (B), into patterns/audio/<id>-a.mp3 and <id>-b.mp3.
// The two files of a pair share one peak, so their loudness stays comparable.
// Usage: node scripts/export_patterns.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { renderScore, SR } from '../src/engine.js'
import { encodeMp3 } from '../src/export.js'
import { loadPiece, replaceNotes, octaveReduce, cents, fmtRatio } from '../src/quiz.js'

// All examples come from the C major prelude: one bar is 16 beats of 0.2 s
const BAR = 3.2
const bars = (a, b) => [(a - 1) * BAR, b * BAR] // bars a to b inclusive, in seconds
const sameClass = (r, c) => Math.abs(cents(octaveReduce(r) / octaveReduce(c))) < 0.5

// play: the excerpt. change: in bars `in`, every note of pitch class `from` becomes `to` (each keeps its octave)
export const PATTERNS = [
  { id: 'p1', piece: 'bach_cmajor', play: [18, 19], change: { in: [18, 18], from: 9 / 8, to: 10 / 9 } },
  { id: 'p2', piece: 'bach_cmajor', play: [16, 17], change: { in: [17, 17], from: 10 / 9, to: 9 / 8 } },
  { id: 'p3', piece: 'bach_cmajor', play: [13, 14], change: { in: [13, 13], from: 9 / 8, to: 10 / 9 } },
  { id: 'p4', piece: 'bach_cmajor', play: [23, 24], change: { in: [23, 23], from: 9 / 8, to: 10 / 9 } },
  { id: 'p5', piece: 'bach_cmajor', play: [6, 7], change: { in: [6, 6], from: 7 / 5, to: 45 / 32 } },
  { id: 'p6', piece: 'bach_cmajor', play: [18, 19], change: { in: [18, 18], from: 4 / 3, to: 27 / 20 } },
]

const peakOf = (a) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0)
const out = new URL('../patterns/audio/', import.meta.url)
mkdirSync(out, { recursive: true })

for (const p of PATTERNS) {
  const code = readFileSync(new URL(`../src/scores/${p.piece}.js`, import.meta.url), 'utf8')
  const pc = loadPiece({ id: p.piece, code })
  const [c0, c1] = bars(...p.change.in)
  const changed = pc.notes.filter((n) => n.t0 >= c0 - 1e-3 && n.t0 < c1 - 1e-3 && sameClass(n.ratio, p.change.from))
  if (!changed.length) throw new Error(`${p.id}: no ${fmtRatio(p.change.from)} in bars ${p.change.in.join('-')}`)
  const varsB = { ...pc.vars, song: replaceNotes(pc.vars.song, changed, (n) => p.change.to * (n.ratio / octaveReduce(n.ratio))) }
  const clip = bars(...p.play)
  const a = (await renderScore(pc.vars, clip)).audio
  const b = (await renderScore(varsB, clip)).audio
  const peak = Math.max(peakOf(a), peakOf(b)) * 10 ** (1 / 20) // shared peak, 1 dB of headroom
  for (const [tag, audio] of [['a', a], ['b', b]]) {
    const blob = await encodeMp3(audio, peak)
    writeFileSync(new URL(`${p.id}-${tag}.mp3`, out), Buffer.from(await blob.arrayBuffer()))
  }
  const written = [...new Set(changed.map((n) => fmtRatio(n.ratio)))].join(', ')
  console.log(`${p.id}: ${p.piece} bars ${p.play.join('-')} (${(a.length / SR).toFixed(1)} s), ` +
    `${changed.length} notes changed in bars ${p.change.in.join('-')}: ${written} to ${fmtRatio(p.change.to)} class`)
}
