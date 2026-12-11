import '@unocss/reset/tailwind.css'
import 'virtual:uno.css'
import {
  EditorView, keymap, lineNumbers, highlightActiveLineGutter, highlightSpecialChars,
  drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightActiveLine,
} from '@codemirror/view'
import { EditorState, Prec } from '@codemirror/state'
import { history, defaultKeymap, historyKeymap, indentWithTab } from '@codemirror/commands'
import { indentOnInput, syntaxHighlighting, defaultHighlightStyle, bracketMatching } from '@codemirror/language'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { javascript } from '@codemirror/lang-javascript'
import { setDiagnostics } from '@codemirror/lint'
import { runUserCode, renderScore, songLocations, SR } from './engine.js'
import { setPlaying, highlightExtension } from './highlight.js'
import { listProjects, getProject, putProject } from './db.js'
import twinkleTemplate from './scores/twinkle_template.js?raw'
import { DEMOS } from './demos.js'
import { initPractice } from './practice.js'
import { initVis } from './vis.js'
import { initFileTree } from './files.js'
import { encodeMidi, encodeWav, encodeMp3 } from './export.js'
import { parseMidi, midiToScore } from './midi_import.js'
import { midiSupported, midiOutputs, setMidiOutput, setMidiNotes, midiTick } from './midi_out.js'
import { initWave, setWaveAudio, setWaveNotes, setWaveMode, draw } from './waveform.js'
import * as player from './player.js'
import { initLang, getLang, t } from './i18n.js'

const $ = (id) => document.getElementById(id)

const settings = Object.assign(
  { waveMode: 'roll', hoverRender: true, loop: true, lang: 'auto', midiMute: true },
  JSON.parse(localStorage.getItem('ratio-music-settings') || '{}'),
)
function saveSettings() {
  localStorage.setItem('ratio-music-settings', JSON.stringify(settings))
}
initLang(settings.lang)

let currentId = null
let currentDemo = null
let forking = false
let dirty = false
let saveTimer = null
let rendering = false
let dragging = false
let dragFrac = 0
let playSchedule = []
let lastHlKey = ''
let lastRender = null
let exporting = false

const cmExtensions = [
  Prec.highest(keymap.of([{ key: 'Mod-Enter', run: () => { doRender(); return true } }])),
  lineNumbers(),
  highlightActiveLineGutter(),
  highlightSpecialChars(),
  history(),
  drawSelection(),
  dropCursor(),
  EditorState.allowMultipleSelections.of(true),
  indentOnInput(),
  syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
  bracketMatching(),
  rectangularSelection(),
  crosshairCursor(),
  highlightActiveLine(),
  highlightSelectionMatches(),
  keymap.of([...defaultKeymap, ...searchKeymap, ...historyKeymap, indentWithTab]),
  javascript(),
  highlightExtension,
  EditorView.updateListener.of((u) => {
    if (u.docChanged) {
      dirty = true
      if (currentDemo != null) forkDemo()
      else scheduleSave()
    }
  }),
  EditorView.theme({
    '&': { height: '100%', fontSize: '1.125rem', backgroundColor: '#ffffff' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
    '.cm-gutters': { backgroundColor: '#fafafa', color: '#a3a3a3' },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 6px 0 10px' },
    '.cm-lintRange-error': { backgroundColor: '#fecaca' },
  }),
]

const editor = new EditorView({
  parent: $('editor'),
  extensions: cmExtensions,
})

function getCode() {
  return editor.state.doc.toString()
}
function setCode(code) {
  editor.setState(EditorState.create({ doc: code, extensions: cmExtensions }))
  dirty = true
}

function scheduleSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(saveCurrent, 400)
}
async function saveCurrent() {
  clearTimeout(saveTimer)
  if (currentId == null) return
  const p = await getProject(currentId)
  if (!p) return
  const code = getCode()
  if (p.code === code) return
  p.code = code
  p.mtime = Date.now()
  await putProject(p)
  await refreshList()
}

function fmtAgo(tm) {
  const d = Date.now() - tm
  const ago = (n, one, many) => t(n === 1 ? one : many, { n })
  if (d < 60e3) return t('just now')
  if (d < 3600e3) return ago(Math.floor(d / 60e3), '1 minute ago', '{n} minutes ago')
  if (d < 86400e3) return ago(Math.floor(d / 3600e3), '1 hour ago', '{n} hours ago')
  if (d < 7 * 86400e3) return ago(Math.floor(d / 86400e3), '1 day ago', '{n} days ago')
  return new Date(tm).toLocaleDateString()
}

function fmtClock(s) {
  s = Math.max(0, Math.floor(s))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

// File tree (nested folders, Examples folder, dragging, context and long press menu) is in files.js
const files = initFileTree({
  list: $('file-list'),
  menu: $('ctxmenu'),
  demos: DEMOS,
  current: () => ({ id: currentDemo == null ? currentId : null, demo: currentDemo }),
  openProject,
  openDemo,
  fmtAgo,
  // The deleted score was open: open the most recent other score, or create one if none are left
  onDeleted: async (id) => {
    if (id !== currentId) return
    const rest = await listProjects()
    if (rest.length === 0) {
      currentId = await putProject({ name: t('Twinkle Twinkle Little Star'), code: twinkleTemplate, mtime: Date.now() })
      setCode(twinkleTemplate)
    } else {
      currentId = rest[0].id
      setCode(rest[0].code)
    }
  },
})
const refreshList = () => files.refresh()

async function openProject(id) {
  if (id === currentId && currentDemo == null) return
  await saveCurrent()
  const p = await getProject(id)
  if (!p) return
  currentId = id
  currentDemo = null
  setCode(p.code)
  clearTimeout(saveTimer)
  files.render()
}

async function openDemo(i) {
  if (currentDemo === i) return
  await saveCurrent()
  currentId = null
  currentDemo = i
  setCode(DEMOS[i].code)
  clearTimeout(saveTimer)
  files.render()
}

async function forkDemo() {
  if (forking || currentDemo == null) return
  forking = true
  const demo = DEMOS[currentDemo]
  currentDemo = null
  const projects = await listProjects()
  let n = 0
  for (const p of projects) {
    if (p.name.startsWith(demo.name + ' - ')) {
      const k = +p.name.slice(demo.name.length + 3)
      if (Number.isInteger(k)) n = Math.max(n, k)
    }
  }
  currentId = await putProject({ name: demo.name + ' - ' + (n + 1), code: getCode(), mtime: Date.now() })
  forking = false
  await refreshList()
}

async function init() {
  let projects = await listProjects()
  if (projects.length === 0) {
    await putProject({ name: t('Twinkle Twinkle Little Star'), code: twinkleTemplate, mtime: Date.now() })
    projects = await listProjects()
  }
  currentId = projects[0].id
  setCode(projects[0].code)
  await refreshList()
}

function setStatus(text, err) {
  $('status').textContent = text
  $('error').textContent = err || ''
  $('errbar').style.display = err ? 'flex' : 'none'
}

const PLAY = '▶︎'
const PAUSE = '⏸︎'
function syncPlayBtn() {
  $('btn-play').textContent = player.isPlaying() ? PAUSE : PLAY
  $('btn-play').disabled = !player.hasAudio()
}

// Score code runs synchronously on the main thread, so an infinite loop freezes the tab. Set a flag in localStorage before running it and clear it afterwards.
// If the flag is still there on the next page load, the last run never finished, so skip auto-render (on startup and when hovering the top bar) until the user renders by hand
const RUN_FLAG = 'ratio-music-running'
let autoRenderPaused = localStorage.getItem(RUN_FLAG) != null
function runGuarded(code) {
  localStorage.setItem(RUN_FLAG, '1')
  try {
    return runUserCode(code)
  } finally {
    localStorage.removeItem(RUN_FLAG)
  }
}

// Editor range of item `item` in part `part`, or null if not found
function itemRange(code, part, item) {
  const locs = songLocations(code)
  return (locs && locs[part] && locs[part][item]) || null
}

// Mark the error range in the editor and scroll to it. Returns the line number of the error
function markError(from, to, message) {
  const doc = editor.state.doc
  from = Math.min(from, doc.length)
  to = Math.min(Math.max(to, from + 1), doc.length)
  editor.dispatch(setDiagnostics(editor.state, [{ from, to, severity: 'error', message }]))
  editor.dispatch({ selection: { anchor: from }, scrollIntoView: true })
  return doc.lineAt(from).number
}

// auto is true for automatic renders (on startup, hovering the top bar). Those are skipped if the last score run did not finish
async function doRender(auto = false) {
  if (rendering) return
  if (auto && autoRenderPaused) {
    setStatus('', t('The last render did not finish (an infinite loop in the score?), so auto-render is paused. Fix the code, then press Render.'))
    return
  }
  autoRenderPaused = false
  rendering = true
  await saveCurrent()
  const code = getCode()
  setStatus('↻ …')
  const btn = $('btn-render')
  btn.disabled = true
  if (player.isPlaying()) {
    player.pause()
    syncPlayBtn()
    await new Promise((r) => setTimeout(r, 40))
  } else {
    await new Promise((r) => setTimeout(r, 20))
  }
  const t0 = performance.now()
  try {
    const vars = runGuarded(code)
    const { audio, notes, rests, beat, env } = await renderScore(vars)
    lastRender = { audio, notes, beat, env }
    playSchedule = []
    const locs = songLocations(code)
    if (locs) {
      for (const nt of notes) {
        const r = locs[nt.part] && locs[nt.part][nt.item]
        if (r) playSchedule.push({ t0: nt.start / SR, t1: nt.start / SR + nt.dur, from: r[0], to: r[1], rest: false })
      }
      for (const rs of rests) {
        const r = locs[rs.part] && locs[rs.part][rs.item]
        if (r) playSchedule.push({ t0: rs.start / SR, t1: rs.start / SR + rs.dur, from: r[0], to: r[1], rest: true })
      }
    }
    player.loadAudio(audio)
    setMidiNotes(notes)
    setWaveAudio(audio)
    setWaveNotes(notes.map((n) => ({ t0: n.start / SR, t1: n.start / SR + n.dur, freq: n.freq })), audio.length / SR)
    syncPlayBtn()
    updateEnvView()
    editor.dispatch(setDiagnostics(editor.state, []))
    dirty = false
    setStatus('✓ ' + ((performance.now() - t0) / 1000).toFixed(2) + 's')
  } catch (e) {
    const dt = ((performance.now() - t0) / 1000).toFixed(2)
    const range = e?.part != null ? itemRange(code, e.part, e.item) : null
    if (e instanceof SyntaxError && typeof e.pos === 'number') {
      // acorn adds "(line:column)" at the end of the message. The line is already shown in front, so drop it
      const msg = e.message.replace(/\s*\(\d+:\d+\)$/, '')
      const ln = editor.state.doc.lineAt(Math.min(e.pos, editor.state.doc.length))
      const line = markError(ln.from, ln.to, msg)
      editor.dispatch({ selection: { anchor: Math.min(e.pos, editor.state.doc.length) } })
      setStatus('✗ ' + dt + 's', t('Syntax error on line {n}: ', { n: line }) + msg)
    } else if (range) {
      // Error in one item of the score (itemError in engine.js): mark that item and show its line
      const line = markError(range[0], range[1], e.message)
      setStatus('✗ ' + dt + 's', t('Line {n}: ', { n: line }) + e.message)
    } else {
      setStatus('✗ ' + dt + 's', String(e?.message || e))
    }
  } finally {
    btn.disabled = false
    rendering = false
  }
}

$('btn-render').onpointerdown = (e) => {
  if (e.button === 0) doRender()
}
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault()
    doRender()
  }
})

function togglePlay() {
  if (player.isPlaying()) player.pause()
  else player.play()
  syncPlayBtn()
}
$('btn-play').onpointerdown = (e) => {
  if (e.button === 0) togglePlay()
}
player.setOnEnd(() => {
  if (settings.loop && player.hasAudio()) player.play()
  syncPlayBtn()
})

$('btn-sidebar').onpointerdown = (e) => {
  if (e.button !== 0) return
  const sb = $('sidebar')
  const open = sb.style.display !== 'none'
  sb.style.display = open ? 'none' : 'flex'
  $('btn-sidebar').textContent = open ? '▶' : '◀'
}

$('btn-newfolder').onclick = () => files.newFolder()
$('btn-new').onpointerdown = async (e) => {
  if (e.button !== 0) return
  await saveCurrent()
  // New scores go into the folder of the current score
  const p = { name: t('Untitled'), code: twinkleTemplate, mtime: Date.now() }
  const folder = files.currentFolder()
  if (folder) p.folder = folder
  const id = await putProject(p)
  currentId = id
  currentDemo = null
  setCode(twinkleTemplate)
  await refreshList()
}

const TAB_ON = 'w-7 h-7 flex items-center justify-center bg-gray-200'
const TAB_OFF = 'w-7 h-7 flex items-center justify-center hover:bg-gray-100'
const TABS = ['files', 'env', 'export', 'settings']
function setTab(tab) {
  for (const t of TABS) $('tab-' + t).className = t === tab ? TAB_ON : TAB_OFF
  $('file-list').style.display = tab === 'files' ? '' : 'none'
  $('btn-new').style.display = tab === 'files' ? '' : 'none'
  $('btn-newfolder').style.display = tab === 'files' ? '' : 'none'
  $('envpanel').style.display = tab === 'env' ? 'flex' : 'none'
  $('exportpanel').style.display = tab === 'export' ? 'flex' : 'none'
  $('settings').style.display = tab === 'settings' ? 'flex' : 'none'
  if (tab === 'env') updateEnvView()
}
for (const t of TABS) $('tab-' + t).onpointerdown = () => setTab(t)

function updateEnvView() {
  const cv = $('envcanvas')
  if (!lastRender || !cv.clientWidth) return
  const e = lastRender.env
  const dpr = window.devicePixelRatio || 1
  const W = Math.round(cv.clientWidth * dpr)
  const H = Math.round(cv.clientHeight * dpr)
  cv.width = W
  cv.height = H
  const ctx = cv.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)
  const dur = e.beat
  const total = dur + e.decayBeats * e.beat + e.releaseSec
  ctx.strokeStyle = '#d4d4d4'
  ctx.lineWidth = dpr
  for (const tm of [e.attackSec, dur, total - e.releaseSec]) {
    const x = tm / total * W
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, H)
    ctx.stroke()
  }
  ctx.strokeStyle = '#111827'
  ctx.lineWidth = 2 * dpr
  ctx.beginPath()
  for (let x = 0; x < W; x++) {
    const tm = x / (W - 1) * total
    let g = Math.pow(e.decayPerSec, tm)
    if (tm < e.attackSec) g *= tm / e.attackSec
    if (tm > total - e.releaseSec) g *= (total - tm) / e.releaseSec
    const y = (1 - 0.92 * g) * (H - 1)
    if (x === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.stroke()
  const f = (v) => String(+v.toFixed(4))
  $('envinfo').textContent =
    'attack_beats     ' + f(e.attackSec / e.beat) + '\n' +
    'decay_beats      ' + f(e.decayBeats) + '\n' +
    'decay_per_second ' + f(e.decayPerSec) + '\n' +
    'release_beats    ' + f(e.releaseSec / e.beat)
}

for (const r of document.querySelectorAll('input[name=wavemode]')) {
  r.checked = r.value === settings.waveMode
  r.onchange = () => {
    settings.waveMode = r.value
    saveSettings()
    setWaveMode(settings.waveMode)
  }
}
{
  const cb = $('opt-hover')
  cb.checked = settings.hoverRender
  cb.onchange = () => {
    settings.hoverRender = cb.checked
    saveSettings()
  }
}
{
  const cb = $('opt-loop')
  cb.checked = settings.loop
  cb.onchange = () => {
    settings.loop = cb.checked
    saveSettings()
  }
}
function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

async function exportName() {
  let name = ''
  if (currentDemo != null) name = DEMOS[currentDemo].name
  else if (currentId != null) {
    const p = await getProject(currentId)
    if (p) name = p.name
  }
  return (name || t('Untitled')).replace(/[/\\:*?"<>|]/g, '-')
}

// Wait for a render in progress (for example one started by hovering the top bar) to finish, and render again if the code changed. Returns true on success
async function ensureRendered() {
  while (rendering) await new Promise((r) => setTimeout(r, 50))
  if (dirty || !lastRender) await doRender()
  return !dirty && lastRender != null
}

async function doExport(kind) {
  if (exporting) return
  exporting = true
  const btns = document.querySelectorAll('#export-btns button')
  for (const b of btns) b.disabled = true
  try {
    if (!(await ensureRendered())) return
    const name = await exportName()
    const midi = { midi: ['bend', ''], mpe: ['mpe', ' (MPE)'], mts: ['mts', ' (MTS)'], '12edo': ['12edo', ' (12-TET)'] }[kind]
    if (midi) download(encodeMidi(lastRender.notes, lastRender.beat, midi[0]), name + midi[1] + '.mid')
    else if (kind === 'wav') download(encodeWav(lastRender.audio), name + '.wav')
    else download(await encodeMp3(lastRender.audio), name + '.mp3')
  } finally {
    for (const b of btns) b.disabled = false
    exporting = false
  }
}
for (const kind of ['midi', 'mpe', 'mts', '12edo', 'wav', 'mp3']) {
  $('btn-exp-' + kind).onclick = () => doExport(kind)
}

// Import a 12-TET MIDI file as a new score next to the current one
$('btn-imp-midi').onclick = () => $('file-midi').click()
$('file-midi').onchange = async (e) => {
  const f = e.target.files[0]
  e.target.value = ''
  if (!f) return
  try {
    const code = midiToScore(parseMidi(new Uint8Array(await f.arrayBuffer())), f.name)
    await saveCurrent()
    const p = { name: f.name.replace(/\.midi?$/i, ''), code, mtime: Date.now() }
    const folder = files.currentFolder()
    if (folder) p.folder = folder
    currentId = await putProject(p)
    currentDemo = null
    setCode(code)
    await refreshList()
    setTab('files')
    doRender()
  } catch (err) {
    setStatus('✗', t('MIDI import failed: ') + (err?.message || err))
  }
}

// Real-time MIDI output. It is off every time the page opens. MIDI access may show a permission prompt,
// so it is only asked for after a click on "Find ports"; nothing runs before that
let midiPort = ''
let midiTimer = 0
const midiSel = $('midi-out')
function applyMidi() {
  const on = setMidiOutput(midiPort)
  player.setVolume(on && settings.midiMute ? 0 : 1)
}
async function fillMidiPorts() {
  try {
    const names = await midiOutputs(fillMidiPorts)
    while (midiSel.options.length > 1) midiSel.remove(1)
    for (const n of names) midiSel.add(new Option(n, n))
    if (!names.includes(midiPort)) midiPort = ''
    midiSel.value = midiPort
    if (!midiTimer) midiTimer = setInterval(() => midiTick(player.getPos(), player.isPlaying()), 25)
    $('midi-note').textContent = names.length ? t('Sends the notes to a MIDI port while playing. Tuned with pitch bend, a different bend on each channel, range 2 semitones') : t('No MIDI output ports found')
    applyMidi()
  } catch (err) {
    $('midi-note').textContent = t('MIDI access was refused: ') + (err?.message || err)
  }
}
if (midiSupported()) {
  $('btn-midi-find').onclick = fillMidiPorts
  midiSel.onchange = () => {
    midiPort = midiSel.value
    applyMidi()
  }
} else {
  midiSel.disabled = true
  $('btn-midi-find').disabled = true
  $('midi-note').textContent = t('This browser has no Web MIDI (Chrome, Edge and Firefox have it)')
}
{
  const cb = $('opt-midimute')
  cb.checked = settings.midiMute
  cb.onchange = () => {
    settings.midiMute = cb.checked
    saveSettings()
    applyMidi()
  }
}

for (const r of document.querySelectorAll('input[name=uilang]')) {
  r.checked = r.value === settings.lang
  r.onchange = () => {
    settings.lang = r.value
    saveSettings()
    location.reload()
  }
}

document.documentElement.lang = getLang() === 'en' ? 'en' : 'zh'
document.title = t('Ratio Piano')
for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.textContent.trim())
for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.title)

const openPractice = initPractice($('practice'))
$('btn-practice').onpointerdown = (e) => {
  if (e.button !== 0) return
  if (player.isPlaying()) {
    player.pause()
    syncPlayBtn()
  }
  openPractice()
}

const toggleVis = initVis($('vis'), { getRender: () => lastRender, player, onToggle: togglePlay })
$('btn-vis').onpointerdown = async (e) => {
  if (e.button !== 0) return
  if (await ensureRendered()) toggleVis()
}

initWave($('wave'), $('wavebox'))

const wavebox = $('wavebox')
function fracFromEvent(e) {
  const rect = wavebox.getBoundingClientRect()
  return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
}
wavebox.addEventListener('pointerdown', (e) => {
  if (!player.hasAudio()) return
  dragging = true
  dragFrac = fracFromEvent(e)
  wavebox.setPointerCapture(e.pointerId)
})
wavebox.addEventListener('pointermove', (e) => {
  if (dragging) dragFrac = fracFromEvent(e)
})
wavebox.addEventListener('pointerup', (e) => {
  if (!dragging) return
  dragging = false
  dragFrac = fracFromEvent(e)
  player.seek(dragFrac * player.getDuration())
  if (!player.isPlaying()) player.play()
  syncPlayBtn()
})
wavebox.addEventListener('pointercancel', () => {
  dragging = false
})
$('topbar').onmouseenter = () => {
  if (dirty && settings.hoverRender && !rendering) doRender(true)
}

function updateHighlight() {
  const seen = new Set()
  const ranges = []
  if (!dirty && playSchedule.length && player.isPlaying()) {
    const pos = player.getPos() + 1 / 60
    for (const ev of playSchedule) {
      if (ev.t0 <= pos && pos < ev.t1 && !seen.has(ev.from)) {
        seen.add(ev.from)
        ranges.push([ev.from, ev.to, ev.rest])
      }
    }
    ranges.sort((a, b) => a[0] - b[0])
  }
  const key = ranges.map((r) => r[0] + ':' + r[1] + (r[2] ? 'r' : '')).join(',')
  if (key !== lastHlKey) {
    lastHlKey = key
    editor.dispatch({ effects: setPlaying.of(ranges) })
  }
}

function uiLoop() {
  const dur = player.getDuration()
  if (dur > 0) {
    const frac = dragging ? dragFrac : player.getPos() / dur
    draw(frac)
    const shown = dragging ? dragFrac * dur : player.getPos()
    $('time').textContent = fmtClock(shown) + ' / ' + fmtClock(dur)
    if (!player.isPlaying() && $('btn-play').textContent !== PLAY) syncPlayBtn()
  }
  updateHighlight()
  requestAnimationFrame(uiLoop)
}
uiLoop()

setWaveMode(settings.waveMode)
// Autosave waits 400 ms, and the browser does not wait for the async saveCurrent when the page closes. Also save when the page goes to the background (switching tabs or apps)
window.addEventListener('beforeunload', saveCurrent)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveCurrent()
})

init().then(() => doRender(true))

// Debug hooks only in dev mode (npx vite), not in the built page
if (import.meta.env.DEV) {
  window.__render = doRender
  window.__schedule = () => playSchedule
  window.__getStatus = () => $('status').textContent + '|' + $('error').textContent
  window.__player = player
  window.__editor = editor
}
