// Tests for the practice page logic: node scripts/test_quiz.mjs
// Checks the wolf interval and complexity rules (including the D minor triad example from the proposal), then makes each question type from the demos and prints them for a sanity check
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { renderScore, planScore, forceTuning, runUserCode } from '../src/engine.js'
import {
  toFraction, fmtRatio, octaveReduce, wolfBetween, tooComplex, loadPiece, heldTogether, barWindows,
  makeEdo, makeIdentify, makeCommonTone, makeLabel, labelScore, parseRatio, semitoneOf, notesIn, overlapping, cents,
} from '../src/quiz.js'

assert.deepEqual(toFraction(40 / 27), [40, 27])
assert.equal(fmtRatio(9 / 8 / 2), '9/16')
assert.equal(fmtRatio(3), '3')
assert.equal(octaveReduce(0), 0) // a rest; this used to loop forever

// In C major, F = 4/3 and A = 5/3. With D as 10/9 it forms a pure fifth 3/2 with A; as 9/8 it forms 40/27, a comma narrower
assert.equal(wolfBetween(10 / 9, 5 / 3), null)
const w = wolfBetween(9 / 8, 5 / 3)
assert.equal(fmtRatio(w.interval), '40/27')
assert.equal(w.pure, 3 / 2)
assert.ok(Math.abs(w.off + 21.506) < 0.01)
// Minor third with F: 4/3 divided by 10/9 is 6/5 (pure); 4/3 divided by 9/8 is 32/27, a comma narrower than 6/5, which is also a wolf
assert.equal(wolfBetween(10 / 9, 4 / 3), null)
assert.equal(fmtRatio(wolfBetween(9 / 8, 4 / 3).interval), '32/27')
// Normal major thirds, minor thirds and octaves must not count as wolves
for (const [a, b] of [[1, 5 / 4], [5 / 4, 3 / 2], [1, 2], [2 / 3, 3 / 2], [9 / 8, 45 / 32]]) {
  assert.equal(wolfBetween(a, b), null, `${fmtRatio(a)} ${fmtRatio(b)}`)
}
console.log('狼音程判断：通过')

// Too complex ratios (p*q of the actual ratio): common pure intervals are not, wolves and the tritone 45/32 are. Wolves also report how far they are from a pure interval.
// The wolf fourth two octaves up, 27/5, is only 135 and is not flagged (a known exception, see quiz.js)
for (const x of [3 / 2, 5 / 4, 6 / 5, 9 / 8, 10 / 9, 15 / 8, 16 / 15, 7 / 4, 7 / 5, 2]) assert.equal(tooComplex(1, x), null, fmtRatio(x))
assert.equal(fmtRatio(tooComplex(9 / 8, 5 / 3).interval), '40/27')
assert.equal(tooComplex(9 / 8, 5 / 3).wolf.pure, 3 / 2)
assert.equal(tooComplex(1, 45 / 32).wolf, null)
assert.equal(tooComplex(1, 81 / 80).nd, 6480)
assert.equal(fmtRatio(tooComplex(9 / 16, 5 / 3).interval), '80/27') // actual ratio, no octave reduction
assert.equal(tooComplex(5 / 9, 3), null)
console.log('复杂比例判断：通过')

// Switching tuning in a part: after { edo: 12 } notes are rounded, { edo: null } switches back to just intonation, only within that part. forceTuning removes the marks
{
  const v = runUserCode('let base_freq = 100\nlet song = [[5/4, {edo: 12}, 5/4, {edo: null}, 5/4], [5/4, 5/4]]')
  const f = planScore(v).map((n) => +n.freq.toFixed(3))
  assert.deepEqual(f, [125, 125.992, 125, 125, 125])
  assert.deepEqual(planScore(forceTuning(v, 12)).map((n) => +n.freq.toFixed(3)), Array(5).fill(125.992))
  assert.deepEqual(planScore(forceTuning(v, null)).map((n) => n.freq), Array(5).fill(125))
  assert.equal(v.song[0].length, 5)
}
console.log('律制切换：通过')

// Note starts are floored to samples and come slightly early: a note that ends just as another starts must not count as held together (a fixed bug, 3/2 and 10/9 at the start of Zelda)
{
  const pc = loadPiece({ id: 't', code: 'let beat_duration = 0.3\nlet song = [[[4], 5/4, [2], 3/2, [4], 10/9], [[12], 1/2]]' })
  const [a, b, c, bass] = pc.notes
  assert.equal(heldTogether(b, c), false)
  assert.equal(heldTogether(a, b), false)
  assert.equal(heldTogether(bass, c), true)
}
console.log('同按判断：通过')

// Random numbers with a fixed seed, so the questions are reproducible
let seed = 1
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)

const dir = new URL('../src/scores/', import.meta.url)
const pieces = readdirSync(dir)
  .filter((f) => f.endsWith('.js') && f !== 'twinkle_template.js')
  .map((f) => loadPiece({ id: f.slice(0, -3), name: f.slice(0, -3), code: readFileSync(new URL(f, dir), 'utf8') }))

// Excerpts: Twinkle has 4 beats per bar and 0.5 s per beat, so 8 beats is 4 seconds, and start times move by one bar from 0
{
  const tw = pieces.find((pc) => pc.demo.id === 'twinkle')
  const ws = barWindows(tw, 8)
  assert.deepEqual(ws[0], [0, 4])
  assert.deepEqual(ws[1], [2, 6])
  for (const pc of pieces) console.log(`${pc.demo.id}：${pc.notes.length} 个音，${pc.end.toFixed(1)} 秒，16 拍的片段 ${barWindows(pc, 16).length} 个`)
}
console.log('切片段：通过')

const show = (q) => `${q.piece.demo.id} ${q.clip.map((x) => x.toFixed(1)).join('～')} 秒`

// Just intonation vs N-tone equal temperament
for (const edos of [[12], [19, 31]]) {
  const q = makeEdo(pieces, 16, edos, rnd)
  assert.ok(edos.includes(q.edo) && q.options[q.answer].edo == null)
  console.log(`纯律 vs ${q.edo} 平均律：${show(q)}，纯律是 ${'AB'[q.answer]}`)
}

// Identify questions: the mystery version is one of the candidates; the notes of the group in the excerpt are all replaced
for (const type of ['second', 'tritone25', 'tritone45', 'seventh']) {
  const q = makeIdentify(pieces, 16, type, rnd)
  if (!q) { console.log(`辨认题 ${type}：示例里出不了`); continue }
  assert.ok(q.answer >= 0 && q.answer < q.options.length)
  console.log(`辨认题 ${type}：${show(q)}，转写写的是 ${q.written.join('，')}，谜题版是 ${q.options[q.answer].label}${q.options[q.answer].aboveG ? '（3/2 上方 ' + q.options[q.answer].aboveG + '）' : ''}，候选 ${q.options.map((o) => o.label).join(' / ')}`)
}

// The seventh question only replaces fourth degrees sounding with 3/2 (a fixed bug: the 4/3 in a IV chord used to be replaced too, which made the description wrong)
const isClass = (r, c) => Math.abs(cents(octaveReduce(r) / octaveReduce(c))) < 0.5
for (let i = 0; i < 20; i++) {
  const q = makeIdentify(pieces, 16, 'seventh', rnd)
  const alt = planScore(q.options[1].vars) // the 27/20 version; notes are in the same order as the original
  const clip = notesIn(q.piece.notes, q.clip)
  q.piece.notes.forEach((n, j) => {
    if (Math.abs(alt[j].ratio - n.ratio) < 1e-12) return
    assert.ok(clip.includes(n), '换掉的音必须在片段里')
    assert.ok(overlapping(clip, n).some((m) => isClass(m.ratio, 3 / 2)), '换掉的音必须和 3/2 同时响')
  })
}
console.log('属七题只换属七和弦里的音：通过')

// Excerpts must include earlier notes whose written duration carries into them (a fixed bug: long notes crossing bar lines in Wet Hands used to be dropped)
{
  const wh = pieces.find((pc) => pc.demo.id === 'wet_hands')
  const win = barWindows(wh, 16).find((w) => wh.notes.some((n) => n.t0 < w[0] - 1e-3 && n.t0 + n.dur > w[0] + 1e-3))
  assert.ok(win, 'Wet Hands 里应该有跨小节线的长音')
  const r = await renderScore(wh.vars, win)
  assert.equal(r.noteCount, notesIn(wh.notes, win).length)
  assert.ok(r.audio.every(Number.isFinite))
}
console.log('片段包含跨进来的长音：通过')

// Just or equal temperament: even with short excerpts there must be more than the tonic and its octaves (otherwise both versions are identical)
for (let i = 0; i < 30; i++) {
  const q = makeEdo(pieces, 1, [12], rnd)
  if (q) assert.ok(notesIn(q.piece.notes, q.clip).some((n) => !isClass(n.ratio, 1)))
}
console.log('纯律题排除只有主音的片段：通过')

// Labeling: a ratio close to 2 rounds to the tonic and must be treated as slightly below 1, so the replaced note is not almost an octave too high
assert.equal(fmtRatio(parseRatio('35/18')), '35/36')
assert.equal(semitoneOf(parseRatio('35/18')), 0)
assert.equal(fmtRatio(parseRatio('2')), '1')
console.log('标注题的主音格：通过')

// Common tone: only one of the two versions moves
{
  const q = makeCommonTone(pieces, 16, rnd)
  assert.ok(q && q.options.length === 2)
  console.log(`共同音：${show(q)}，音 ${q.note}（转写 ${q.written.join('，')}），挪 ${fmtRatio(q.comma)}，没挪的是 ${'AB'[q.answer]}`)
}

// Labeling: the simplest choice is never more complex than the transcription; the ratios given must round to the same 12-TET semitone as before
{
  const q = makeLabel(pieces, 16, rnd)
  assert.ok(q.best.score <= q.originalScore + 1e-9)
  for (const [i, s] of q.slots.entries()) {
    assert.equal(semitoneOf(q.best.choice[i]), s.semitone)
    console.log(`  标注音 ${i + 1}：转写 ${s.written.join('，')}，候选 ${s.candidates.map(fmtRatio).join(' ')}`)
  }
  console.log(`标注题：${show(q)}，转写复杂度 ${q.originalScore.toFixed(1)}，最简单 ${q.best.score.toFixed(1)}（${q.best.choice.map(fmtRatio).join('、')}）`)
  assert.equal(fmtRatio(parseRatio('10/9')), '10/9')
  assert.equal(fmtRatio(parseRatio('20/9')), '10/9')
  assert.equal(parseRatio('abc'), null)
}

// Render an excerpt and the focus chords of an identify question
{
  const q = makeIdentify(pieces, 16, 'second', rnd)
  const a = await renderScore(q.options[0].vars, q.clip)
  const f = await renderScore(q.options[0].focus)
  assert.ok(a.audio.every(Number.isFinite) && f.audio.every(Number.isFinite))
  console.log(`渲染：片段 ${a.seconds.toFixed(1)} 秒，聚焦和弦 ${f.seconds.toFixed(1)} 秒 ${f.noteCount} 个音`)
}
console.log('渲染：通过')
