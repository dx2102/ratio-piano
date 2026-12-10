// Practice page: a full-screen layer over the editor. Questions and grading are in quiz.js; this file handles the UI, settings and playback.
// Settings (question type, source, beats, N of the equal temperament, focus) are kept in localStorage for next time
import { renderScore, SR } from './engine.js'
import { DEMOS } from './demos.js'
import { listProjects } from './db.js'
import {
  loadPiece, makeEdo, makeIdentify, makeCommonTone, makeLabel, labelScore, labelVars, parseRatio, semitoneOf,
  fmtRatio, COMPLEX_LIMIT, PATTERNS,
} from './quiz.js'
import { t, getLang } from './i18n.js'

const BTN = 'px-3 py-1 shrink-0 whitespace-nowrap border border-gray-500 rounded-lg hover:bg-black hover:text-white disabled:opacity-30'
const FADE = 0.01
const SETTINGS_KEY = 'ratio-music-practice'

// The hardest one, 7/5 vs 45/32, goes last
const TYPES = ['edo', 'second', 'tritone25', 'seventh', 'common', 'label', 'tritone45']
const ID_TYPES = ['second', 'tritone25', 'seventh', 'tritone45']
const TYPE_NAMES = {
  edo: 'Just or equal temperament',
  second: '9/8 or 10/9',
  tritone25: 'Tritone: 7/5 or 25/18',
  tritone45: 'Tritone: 7/5 or 45/32 (hard)',
  seventh: 'Seventh of the dominant seventh',
  common: 'Did the common tone move?',
  label: 'Label the ratios',
}

const settings = Object.assign(
  { type: 'edo', source: 'demos', beats: 16, edos: '12', focus: false },
  JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'),
)
if (!TYPES.includes(settings.type)) settings.type = settings.type === 'tritone' ? 'tritone25' : 'edo' // question type saved by an older version
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))

let root = null
let q = null // current question
let audios = [] // excerpt audio for each of q.options; the labeling question has only one, the original transcription
let focusAudios = [] // focus chords for the identify questions
let gain = 1
let chosen = null
let busy = false
let again = false // settings changed during a render; make a new question with the new settings when it finishes
let message = ''
let myScores = [] // my scores [{ id, name, code }], refreshed each time the practice page opens
const pieceCache = new Map() // maps score code to the result of loadPiece
const score = Object.fromEntries(TYPES.map((k) => [k, [0, 0]]))
let labelInputs = [] // text in the labeling question inputs
let labelResult = null // whether the labeling question was submitted (submitting reveals the transcription and the simplest choice; the inputs stay editable)

let ctx = null
let playing = null // { src, g, t0, dur }

const el = (tag, cls, text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}
const button = (text, fn, cls = BTN) => {
  const b = el('button', cls, text)
  b.onclick = fn
  return b
}
const fmtSec = (s) => s.toFixed(1) + 's'
// List separators follow the UI language: Chinese uses full-width commas and semicolons
const list = (xs) => xs.join(t(', '))
// Join candidates as "a, b or c" (in Chinese, with the Chinese enumeration comma and word for "or"). The ratios contain slashes, so joining them with / is hard to read
const orList = (xs) => t('{a} or {b}', { a: xs.slice(0, -1).join(getLang() === 'zh' ? '、' : ', '), b: xs.at(-1) })

// ---------- Playback ----------

function stop() {
  if (!playing) return
  const { src, g } = playing
  const now = ctx.currentTime
  g.gain.cancelScheduledValues(now)
  g.gain.setValueAtTime(g.gain.value, now)
  g.gain.linearRampToValueAtTime(0, now + FADE)
  src.stop(now + FADE + 0.01)
  playing = null
}

// k is the gain factor: all versions of a question use the same one, so loudness differences do not give away the answer
function playAudio(a, k = gain) {
  stop()
  if (!a) return
  if (!ctx) ctx = new AudioContext({ sampleRate: SR })
  if (ctx.state === 'suspended') ctx.resume()
  const buf = new AudioBuffer({ length: a.length, sampleRate: SR, numberOfChannels: 1 })
  const ch = buf.getChannelData(0)
  for (let i = 0; i < a.length; i++) ch[i] = a[i] * k
  const src = ctx.createBufferSource()
  src.buffer = buf
  const g = ctx.createGain()
  src.connect(g).connect(ctx.destination)
  const now = ctx.currentTime
  g.gain.setValueAtTime(0, now)
  g.gain.linearRampToValueAtTime(1, now + FADE)
  src.start(now)
  const me = { src, g, t0: now, dur: buf.duration }
  src.onended = () => { if (playing === me) playing = null }
  playing = me
}

const peakGain = (list) => {
  let peak = 0
  for (const a of list) for (let i = 0; i < a.length; i++) peak = Math.max(peak, Math.abs(a[i]))
  return peak > 0 ? 0.9 / peak : 0
}

// Identify questions: i = -1 is the mystery version, 0 and up are the candidates. With focus on, the held chords are played
function playOption(i) {
  const list = settings.focus && focusAudios.length ? focusAudios : audios
  playAudio(i < 0 ? list[q.answer] : list[i])
}

// ---------- Question source ----------

function piecesFor(source) {
  let list
  if (source === 'demos') list = DEMOS
  else if (source === 'mine') list = myScores
  else list = [...DEMOS, ...myScores].filter((d) => 'one:' + d.id === source)
  const out = []
  for (const d of list) {
    if (!pieceCache.has(d.code)) {
      try {
        pieceCache.set(d.code, loadPiece(d))
      } catch {
        pieceCache.set(d.code, null) // skip scores that do not run (for example ones still being written)
      }
    }
    const pc = pieceCache.get(d.code)
    if (pc && pc.notes.length) out.push({ ...pc, demo: d })
  }
  return out
}

// ---------- Making questions ----------

function makeQuestion(pieces) {
  const beats = Math.max(1, Math.round(settings.beats) || 16)
  const type = settings.type
  if (type === 'edo') {
    const edos = String(settings.edos).split(/[\s,，]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0)
    return makeEdo(pieces, beats, edos.length ? edos : [12])
  }
  if (type === 'common') return makeCommonTone(pieces, beats)
  if (type === 'label') return makeLabel(pieces, beats)
  return makeIdentify(pieces, beats, type)
}

async function next() {
  if (busy) {
    again = true
    return
  }
  busy = true
  stop()
  chosen = null
  q = null
  labelInputs = []
  labelResult = null
  message = t('Rendering…')
  draw()
  try {
    const pieces = piecesFor(settings.source)
    if (!pieces.length) throw new Error(t('No score in this source can be played.'))
    const type = settings.type
    const nq = makeQuestion(pieces)
    if (!nq) throw new Error(t('No question of this type can be made from this source. Try another source or more beats.'))
    const out = []
    const focus = []
    if (type !== 'label') {
      for (const o of nq.options) out.push((await renderScore(o.vars ?? o, nq.clip)).audio)
      if (nq.options[0].focus) for (const o of nq.options) focus.push((await renderScore(o.focus)).audio)
    } else {
      out.push((await renderScore(nq.piece.vars, nq.clip)).audio)
    }
    if (again || settings.type !== type) return // settings changed during the render: drop this question, finally makes a new one
    gain = peakGain([...out, ...focus])
    audios = out
    focusAudios = focus
    q = nq
    message = ''
  } catch (e) {
    message = String(e.message || e)
  } finally {
    busy = false
    if (again) {
      again = false
      next()
    } else draw()
  }
}

function answer(i) {
  if (chosen != null || !q) return
  chosen = i
  const s = score[settings.type]
  s[1]++
  if (i === q.answer) s[0]++
  draw()
}

// ---------- Drawing ----------

function issueText(c) {
  let s = t('with {a}: {iv}', { a: fmtRatio(c.with), iv: fmtRatio(c.interval) })
  if (c.wolf) {
    s += t(' ({c} cents {dir} than {p})', {
      c: Math.abs(c.wolf.off).toFixed(1), dir: c.wolf.off < 0 ? t('narrower') : t('wider'), p: fmtRatio(c.wolf.pure),
    })
  }
  return s
}

function verdict(box, ok, text) {
  box.append(el('p', 'mb-2 font-bold ' + (ok ? 'text-green-700' : 'text-red-600'), (ok ? '✓ ' : '✗ ') + text))
}

function answerRow(box, labels) {
  const row = el('div', 'flex flex-wrap gap-2 mb-3')
  labels.forEach((lab, i) => {
    const b = button(lab, () => answer(i))
    b.disabled = chosen != null
    row.append(b)
  })
  box.append(row)
}

function abRow(box) {
  const row = el('div', 'flex gap-2 mb-3')
  row.append(button('▶ A', () => playAudio(audios[0])), button('▶ B', () => playAudio(audios[1])))
  box.append(row)
}

function drawEdo(box) {
  box.append(el('p', 'mb-3', t('The same excerpt is played in just intonation and in {n}-tone equal temperament. Which one is just intonation?', { n: q.edo })))
  abRow(box)
  answerRow(box, ['A', 'B'].map((x) => t('{x} is just intonation', { x })))
  if (chosen != null) verdict(box, chosen === q.answer, t('Just intonation was {x}.', { x: 'AB'[q.answer] }))
}

// In the seventh question, each candidate also shows its ratio above 3/2, like "27/20 (9/5 above 3/2)". No F or G, since the tonic is not always C
const longLabel = (o) => (o.aboveG ? t('{r} ({s} above 3/2)', { r: o.label, s: o.aboveG }) : o.label)

function drawIdentify(box) {
  box.append(el('p', 'mb-1', t('In the mystery version, the red-marked notes all use one ratio: {g}. Listen to it, compare it with the candidates, and say which one it is.', {
    g: orList(q.options.map((o) => o.label)),
  })))
  if (q.type === 'seventh') box.append(el('p', 'mb-1 text-sm text-gray-500', t('The marked notes play the seventh of the dominant seventh chord, which is built on 3/2. Measured from 3/2, the candidates 4/3, 27/20 and 21/16 are the sevenths 16/9, 9/5 and 7/4.')))
  box.append(el('p', 'mb-3 text-sm text-gray-500', t('Ratios are relative to the tonic. Key 0 plays the mystery version, keys 1 to {n} play the candidates.', { n: q.options.length })))
  const row = el('div', 'flex flex-wrap gap-2 mb-3')
  row.append(button('▶ ' + t('Mystery'), () => playOption(-1), BTN + ' font-bold'))
  q.options.forEach((o, i) => row.append(button('▶ ' + o.label, () => playOption(i), BTN + ' font-mono')))
  box.append(row)
  answerRow(box, q.options.map((o) => t('It is {x}', { x: o.label })))
  if (chosen == null) return
  verdict(box, chosen === q.answer, t('The mystery version used {x}.', { x: longLabel(q.options[q.answer]) }))
  box.append(el('p', 'mb-2 text-sm', t('In the transcription: {w}', { w: list(q.written) })))
  patternLine(box)
  for (const o of q.options) {
    const d = el('div', 'text-sm mb-1')
    d.append(el('span', 'font-mono font-bold mr-2', o.label))
    d.append(o.issues.length
      ? el('span', 'text-red-600', t('too complex: ') + o.issues.map(issueText).join(t('; ')))
      : el('span', 'text-green-700', t('no complex ratio with the notes around it')))
    box.append(d)
  }
  box.append(el('p', 'text-sm text-gray-500 mt-1', t('"Too complex" means p*q > {k} for the actual ratio p/q.', { k: COMPLEX_LIMIT })))
}

function drawCommon(box) {
  box.append(el('p', 'mb-1', t('The note {n} appears several times in this excerpt. In one version it always stays the same; in the other it moves by a syntonic comma (81/80) halfway through. Which version keeps it fixed?', { n: q.note })))
  box.append(el('p', 'mb-3 text-sm text-gray-500', t('Gray marks: the same in both versions. Red marks: moved in one of the two versions. Ratios are relative to the tonic.')))
  abRow(box)
  answerRow(box, ['A', 'B'].map((x) => t('{x} stays fixed', { x })))
  if (chosen == null) return
  verdict(box, chosen === q.answer, t('{x} stays fixed. In the other version the note moves {dir} from {s}.', {
    x: 'AB'[q.answer], dir: q.comma > 1 ? t('up by 81/80') : t('down by 81/80'), s: fmtSec(q.moveAt),
  }))
  box.append(el('p', 'mb-2 text-sm', t('In the transcription: {w}', { w: list(q.written) })))
  patternLine(box)
}

// After answering: the pattern from the pattern summary that the question is about, if any
function patternLine(box) {
  if (!q.pattern) return
  box.append(el('p', 'mb-2 text-sm text-gray-700', t('Related pattern {n}: {text}', { n: q.pattern, text: t(PATTERNS[q.pattern]) })))
}

// Labeling question: changing an input only updates the status below instead of redrawing everything, so the input keeps focus
function drawLabel(box) {
  box.append(el('p', 'mb-1', t('Give a ratio to each marked note. Each ratio must round to the same note in 12-tone equal temperament, so the melody stays the same. Try to make the ratios with the surrounding notes as simple as you can.')))
  box.append(el('p', 'mb-3 text-sm text-gray-500', t('Every note of that pitch in the excerpt gets your ratio (octaves are kept). Ratios are relative to the tonic, for example 10/9.')))
  const errs = q.slots.map(() => el('span', 'text-sm text-red-600 whitespace-nowrap'))
  const parsed = () => q.slots.map((s, i) => {
    const r = parseRatio(labelInputs[i] ?? '')
    if (r != null && semitoneOf(r) === s.semitone) return r
    return null
  })
  // Submitting only reveals the transcription and the simplest choice. You can keep editing, and the "Yours" row follows
  const yours = { score: el('span', 'text-right'), ratios: el('span', '') }
  const refresh = () => {
    q.slots.forEach((s, i) => {
      const txt = labelInputs[i] ?? ''
      const r = parseRatio(txt)
      errs[i].textContent = !txt ? '' : r == null ? t('Write a ratio like 10/9')
        : semitoneOf(r) !== s.semitone ? t('This is a different note in 12-tone equal temperament') : ''
    })
    const choice = parsed()
    const ready = choice.every((c) => c != null)
    mine.disabled = !ready
    if (submit) submit.disabled = !ready
    yours.score.textContent = ready ? labelScore(q, choice).toFixed(1) : '-'
    yours.ratios.textContent = ready ? choice.map(fmtRatio).join('  ') : ''
  }
  // Align the rows with a grid: one column for the label (no wrapping), one for the input, one for the hint
  const grid = el('div', 'grid items-center gap-x-3 gap-y-2 mb-2')
  grid.style.gridTemplateColumns = 'max-content max-content 1fr'
  q.slots.forEach((s, i) => {
    const input = el('input', 'w-24 px-2 py-1 border border-gray-400 rounded font-mono')
    input.value = labelInputs[i] ?? ''
    input.placeholder = '?/?'
    input.oninput = () => { labelInputs[i] = input.value; refresh() }
    const note = el('div', 'flex flex-wrap gap-x-3')
    note.append(errs[i])
    if (labelResult) note.append(el('span', 'text-sm text-gray-600 whitespace-nowrap', t('transcription: {w}', { w: list(s.written) })))
    const where = s.semitone === 0 ? 'Note {i}: the tonic' : s.semitone === 1 ? 'Note {i}: 1 semitone above the tonic' : 'Note {i}: {k} semitones above the tonic'
    grid.append(el('span', 'whitespace-nowrap', t(where, { i: i + 1, k: s.semitone })), input, note)
  })
  box.append(grid)
  const row = el('div', 'flex flex-wrap gap-2 my-3')
  const playVersion = async (choice) => {
    const a = (await renderScore(labelVars(q, choice), q.clip)).audio
    playAudio(a, peakGain([a]))
  }
  const mine = button('▶ ' + t('My version'), () => playVersion(parsed()))
  row.append(mine)
  let submit = null
  if (labelResult) {
    row.append(button('▶ ' + t('Transcription'), () => playAudio(audios[0], peakGain(audios))))
    row.append(button('▶ ' + t('Simplest'), () => playVersion(q.best.choice)))
  } else {
    submit = button(t('Submit'), () => {
      labelResult = true
      draw()
    })
    row.append(submit)
  }
  box.append(row)
  if (labelResult) {
    box.append(el('p', 'text-sm mb-1', t('Total complexity of the ratios between these notes and the notes sounding with them (log2 of p*q, smaller is simpler). You can keep changing your ratios:')))
    const table = el('div', 'grid gap-x-4 text-sm font-mono mb-1')
    table.style.gridTemplateColumns = 'auto auto 1fr'
    table.append(el('span', '', t('Yours')), yours.score, yours.ratios)
    const line = (name, v, ratios) => table.append(el('span', '', name), el('span', 'text-right', v.toFixed(1)), el('span', '', ratios))
    line(t('Transcription'), q.originalScore, q.slots.map((s) => list(s.written)).join(t('; ')))
    line(t('Simplest'), q.best.score, q.best.choice.map(fmtRatio).join('  '))
    box.append(table)
    box.append(el('p', 'text-sm text-gray-500 mt-1', t('The simplest is not always the best sounding; the transcription is there for comparison.')))
  }
  refresh()
}

// Progress bar: gray background, black playhead, red marks for the notes the question is about, gray marks for notes that are the same in both versions (common-tone question).
// With focus on, the held chord plays instead of the excerpt: the focused mark is drawn bold and the playhead is hidden
const focusing = () => settings.focus && focusAudios.length > 0
let head = null
function drawBar(box) {
  const len = audios[0] ? audios[0].length / SR : 1
  const bar = el('div', 'relative h-3 bg-gray-100 border border-gray-300 rounded mb-4')
  const mark = (m, cls) => {
    const d = el('div', 'absolute top-0 bottom-0 ' + cls)
    d.style.left = (m / len * 100) + '%'
    bar.append(d)
  }
  for (const m of q.sameMarks || []) mark(m, 'w-0.5 bg-gray-400')
  for (const m of q.marks || []) mark(m, 'w-0.5 bg-red-600')
  if (focusing() && q.targetMark != null) mark(q.targetMark, 'w-1.5 bg-red-600')
  head = el('div', 'absolute top-0 bottom-0 w-0.5 bg-black')
  head.style.display = 'none'
  bar.append(head)
  box.append(bar)
}
function barLoop() {
  if (root && root.style.display !== 'none' && head) {
    if (playing && !focusing()) {
      head.style.display = ''
      head.style.left = (Math.min(1, (ctx.currentTime - playing.t0) / playing.dur) * 100) + '%'
    } else head.style.display = 'none'
  }
  requestAnimationFrame(barLoop)
}

function settingsRow() {
  const row = el('div', 'flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 border-b border-gray-200 text-sm')
  const field = (label, control) => {
    const l = el('label', 'flex items-center gap-1')
    l.append(label, control)
    row.append(l)
  }
  const sel = el('select', 'border border-gray-400 rounded px-1 py-0.5 max-w-64')
  const opt = (value, text, parent = sel) => {
    const o = el('option', '', text)
    o.value = value
    o.selected = settings.source === value
    parent.append(o)
  }
  opt('demos', t('All examples'))
  opt('mine', t('All my scores'))
  const g1 = el('optgroup')
  g1.label = t('One example')
  DEMOS.forEach((d) => opt('one:' + d.id, d.name, g1))
  sel.append(g1)
  if (myScores.length) {
    const g2 = el('optgroup')
    g2.label = t('One of my scores')
    myScores.forEach((d) => opt('one:' + d.id, d.name, g2))
    sel.append(g2)
  }
  sel.onchange = () => { settings.source = sel.value; saveSettings(); next() }
  field(t('From') + ' ', sel)

  const beats = el('input', 'w-12 px-1 py-0.5 border border-gray-400 rounded text-right')
  beats.inputMode = 'numeric'
  beats.value = settings.beats
  beats.title = t('Excerpts start at a bar line. How long a beat is depends on the score.')
  beats.onchange = () => {
    const v = Math.round(parseFloat(beats.value))
    if (v >= 1) { settings.beats = v; saveSettings(); next() } else beats.value = settings.beats
  }
  field(t('Beats') + ' ', beats)

  if (settings.type === 'edo') {
    const edos = el('input', 'w-24 px-1 py-0.5 border border-gray-400 rounded font-mono')
    edos.value = settings.edos
    edos.placeholder = '12, 19, 31'
    edos.onchange = () => { settings.edos = edos.value; saveSettings(); next() }
    field(t('Equal temperaments') + ' ', edos)
  }
  if (ID_TYPES.includes(settings.type)) {
    const cb = el('input')
    cb.type = 'checkbox'
    cb.checked = settings.focus
    cb.onchange = () => { settings.focus = cb.checked; saveSettings(); stop(); draw() }
    const l = el('label', 'flex items-center gap-1 cursor-pointer')
    l.title = t('Play only the chord at one of the marked notes (shown bold), held for a few seconds')
    l.append(cb, t('Focus: hold the chord'))
    row.append(l)
  }
  return row
}

function draw() {
  root.innerHTML = ''
  const top = el('div', 'flex items-center gap-2 px-3 h-11 border-b border-gray-200 shrink-0')
  top.append(el('div', 'font-bold mr-2', t('Practice')))
  const type = el('select', 'border border-gray-400 rounded px-1 py-0.5')
  for (const k of TYPES) {
    const o = el('option', '', t(TYPE_NAMES[k]))
    o.value = k
    o.selected = settings.type === k
    type.append(o)
  }
  type.onchange = () => { settings.type = type.value; saveSettings(); next() }
  top.append(type)
  if (settings.type !== 'label') {
    const [r, n] = score[settings.type]
    top.append(el('span', 'ml-3 text-gray-600 tabular-nums', t('Correct {r} / {n}', { r, n })))
  }
  top.append(el('span', 'flex-1'))
  top.append(button('✕', close, 'w-8 h-8 rounded-lg hover:bg-gray-200'))
  root.append(top, settingsRow())

  const box = el('div', 'max-w-3xl w-full mx-auto px-4 py-5 overflow-y-auto')
  root.append(box)
  if (message || !q) {
    box.append(el('p', 'text-gray-500', message))
    return
  }
  box.append(el('div', 'text-sm text-gray-500 mb-2', q.piece.demo.name + ' · ' + fmtSec(q.clip[0]) + '-' + fmtSec(q.clip[1]) +
    (q.type === 'label' ? '' : ' · ' + t('Enter: next question'))))
  drawBar(box)
  if (q.type === 'edo') drawEdo(box)
  else if (q.type === 'common') drawCommon(box)
  else if (q.type === 'label') drawLabel(box)
  else drawIdentify(box)
  if (chosen != null || labelResult) box.append(button(t('Next'), next, BTN + ' mt-4'))
}

// Shortcuts: number keys play (0 is the mystery version in identify questions), Enter goes to the next question after answering, Esc closes. Ignored while typing in an input
function onKey(e) {
  if (root.style.display === 'none' || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') {
    if (e.key === 'Escape') e.target.blur()
    return
  }
  const n = Number(e.key)
  if (q && /^[0-9]$/.test(e.key)) { // Number(e.key) alone is not enough: a space converts to 0 and would play the mystery version
    if (ID_TYPES.includes(q.type)) {
      if (n === 0) playOption(-1)
      else if (n <= q.options.length) playOption(n - 1)
    } else if (q.type !== 'label' && n >= 1 && n <= audios.length) playAudio(audios[n - 1])
  } else if (e.key === 'Enter' && (chosen != null || labelResult)) next()
  else if (e.key === 'Escape') close()
  else return
  e.preventDefault()
}

function close() {
  stop()
  root.style.display = 'none'
}

export function initPractice(rootEl) {
  root = rootEl
  root.style.display = 'none'
  document.addEventListener('keydown', onKey)
  barLoop()
  return async function open() {
    document.activeElement?.blur() // if the editor still has focus, keys pressed on the practice page would silently go into the score below
    root.style.display = 'flex'
    myScores = (await listProjects()).map((p) => ({ id: 'p' + p.id, name: p.name, code: p.code }))
    // The single score chosen last time was deleted: fall back to all examples. Otherwise the dropdown shows the first option while the page says no score can be played
    if (settings.source.startsWith('one:') && ![...DEMOS, ...myScores].some((d) => 'one:' + d.id === settings.source)) {
      settings.source = 'demos'
      saveSettings()
      q = null
    }
    if (!q && !busy) next()
    else draw()
  }
}
