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
import { listProjects, getProject, putProject, deleteProject } from './db.js'
import twinkleTemplate from './scores/twinkle_template.js?raw'
import { DEMOS } from './demos.js'
import { initPractice } from './practice.js'
import { initVis } from './vis.js'
import { encodeMidi, encodeWav, encodeMp3 } from './export.js'
import { initWave, setWaveAudio, setWaveNotes, setWaveMode, draw } from './waveform.js'
import * as player from './player.js'
import { initLang, getLang, t } from './i18n.js'

const $ = (id) => document.getElementById(id)

const settings = Object.assign(
  { waveMode: 'peak', hoverRender: true, loop: true, lang: 'auto', collapsed: [] },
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
  if (d < 60e3) return t('just now')
  if (d < 3600e3) return t('{n} min ago', { n: Math.floor(d / 60e3) })
  if (d < 86400e3) return t('{n} h ago', { n: Math.floor(d / 3600e3) })
  if (d < 7 * 86400e3) return t('{n} d ago', { n: Math.floor(d / 86400e3) })
  return new Date(tm).toLocaleDateString()
}

function fmtClock(s) {
  s = Math.max(0, Math.floor(s))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

let ctxTargetId = null

// 文件夹：每个乐谱可以有一个 folder 字段（文件夹名），没有就在最外层。不单独存文件夹，
// 文件夹里的乐谱都移走了，文件夹也就没了。列表里先列文件夹（按名字排），再列不在文件夹里的乐谱
function fileItem(p, indent) {
  const li = document.createElement('li')
  li.className = (indent ? 'pl-8 pr-3' : 'px-3') + ' py-2 cursor-pointer border-b border-gray-100 ' +
    (p.id === currentId ? 'bg-gray-200' : 'hover:bg-gray-100')
  const name = document.createElement('div')
  name.textContent = p.name
  name.className = 'truncate'
  const time = document.createElement('div')
  time.textContent = fmtAgo(p.mtime)
  time.className = 'text-sm text-gray-500'
  li.appendChild(name)
  li.appendChild(time)
  li.onpointerdown = (e) => { if (e.button === 0) openProject(p.id) }
  li.oncontextmenu = (e) => {
    e.preventDefault()
    ctxTargetId = p.id
    const m = $('ctxmenu')
    m.classList.remove('hidden')
    m.style.left = Math.min(e.clientX, window.innerWidth - 170) + 'px'
    m.style.top = Math.min(e.clientY, window.innerHeight - 120) + 'px'
  }
  return li
}

function folderItem(name, count) {
  const open = !settings.collapsed.includes(name)
  const li = document.createElement('li')
  li.className = 'px-3 py-1.5 cursor-pointer border-b border-gray-100 bg-gray-50 hover:bg-gray-100 truncate select-none'
  li.textContent = (open ? '▾ 📁 ' : '▸ 📁 ') + name + ' (' + count + ')'
  li.title = t('Click to fold, right-click to rename')
  li.onpointerdown = (e) => {
    if (e.button !== 0) return
    settings.collapsed = open ? [...settings.collapsed, name] : settings.collapsed.filter((x) => x !== name)
    saveSettings()
    refreshList()
  }
  li.oncontextmenu = (e) => {
    e.preventDefault()
    renameFolder(name)
  }
  return li
}

async function folderNames() {
  return [...new Set((await listProjects()).map((p) => p.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b))
}

// 改文件夹名就是改里面每个乐谱的 folder 字段；改成空的，里面的乐谱就回到最外层（不删乐谱）。
// 不动 mtime，免得列表顺序因为整理文件夹而变
async function renameFolder(name) {
  const input = prompt(t('Rename folder "{name}" (leave empty to move its scores out of the folder):', { name }), name)
  if (input == null) return
  const to = input.trim()
  if (to === name) return
  for (const p of await listProjects()) {
    if (p.folder !== name) continue
    if (to) p.folder = to
    else delete p.folder
    await putProject(p)
  }
  settings.collapsed = settings.collapsed.filter((x) => x !== name)
  saveSettings()
  await refreshList()
}

async function refreshList() {
  const projects = await listProjects()
  const ul = $('file-list')
  ul.innerHTML = ''
  const folders = new Map()
  for (const p of projects) {
    if (!p.folder) continue
    if (!folders.has(p.folder)) folders.set(p.folder, [])
    folders.get(p.folder).push(p)
  }
  for (const name of [...folders.keys()].sort((a, b) => a.localeCompare(b))) {
    const items = folders.get(name)
    ul.appendChild(folderItem(name, items.length))
    if (!settings.collapsed.includes(name)) for (const p of items) ul.appendChild(fileItem(p, true))
  }
  for (const p of projects) if (!p.folder) ul.appendChild(fileItem(p, false))
}

async function openProject(id) {
  if (id === currentId && currentDemo == null) return
  await saveCurrent()
  const p = await getProject(id)
  if (!p) return
  currentId = id
  currentDemo = null
  setCode(p.code)
  clearTimeout(saveTimer)
  renderDemoList()
  await refreshList()
}

async function openDemo(i) {
  if (currentDemo === i) return
  await saveCurrent()
  currentId = null
  currentDemo = i
  setCode(DEMOS[i].code)
  clearTimeout(saveTimer)
  renderDemoList()
  await refreshList()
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
  renderDemoList()
  await refreshList()
}

function renderDemoList() {
  const ul = $('demo-list')
  ul.innerHTML = ''
  DEMOS.forEach((d, i) => {
    const li = document.createElement('li')
    li.className = 'px-3 py-2 cursor-pointer border-b border-gray-100 truncate ' +
      (i === currentDemo ? 'bg-gray-200' : 'hover:bg-gray-100')
    li.textContent = d.name
    li.onpointerdown = (e) => { if (e.button === 0) openDemo(i) }
    ul.appendChild(li)
  })
}

async function init() {
  let projects = await listProjects()
  if (projects.length === 0) {
    await putProject({ name: t('Twinkle Twinkle Little Star'), code: twinkleTemplate, mtime: Date.now() })
    projects = await listProjects()
  }
  currentId = projects[0].id
  setCode(projects[0].code)
  renderDemoList()
  await refreshList()
}

function setStatus(text, err) {
  $('status').textContent = text
  $('error').textContent = err || ''
  $('errbar').style.display = err ? 'flex' : 'none'
}

function syncPlayBtn() {
  $('btn-play').textContent = player.isPlaying() ? '⏸︎' : '▶︎'
  $('btn-play').disabled = !player.hasAudio()
}

async function doRender() {
  if (rendering) return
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
    const vars = runUserCode(code)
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
    setWaveAudio(audio)
    setWaveNotes(notes.map((n) => ({ t0: n.start / SR, t1: n.start / SR + n.dur, freq: n.freq })), audio.length / SR)
    syncPlayBtn()
    updateEnvView()
    editor.dispatch(setDiagnostics(editor.state, []))
    dirty = false
    setStatus('✓ ' + ((performance.now() - t0) / 1000).toFixed(2) + 's')
  } catch (e) {
    const dt = ((performance.now() - t0) / 1000).toFixed(2)
    if (e instanceof SyntaxError && typeof e.pos === 'number') {
      const pos = Math.min(e.pos, editor.state.doc.length)
      const ln = editor.state.doc.lineAt(pos)
      const to = ln.to > ln.from ? ln.to : Math.min(ln.from + 1, editor.state.doc.length)
      editor.dispatch(setDiagnostics(editor.state, [{
        from: ln.from,
        to,
        severity: 'error',
        message: e.message,
      }]))
      editor.dispatch({ selection: { anchor: pos }, scrollIntoView: true })
      const line = e.loc ? t('Line {n}: ', { n: e.loc.line }) : ''
      setStatus('✗ ' + dt + 's', line + t('syntax error ') + e.message)
    } else {
      setStatus('✗ ' + dt + 's', String(e.message || e))
    }
  } finally {
    btn.disabled = false
    rendering = false
  }
}

$('btn-render').onpointerdown = doRender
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

$('btn-new').onpointerdown = async (e) => {
  if (e.button !== 0) return
  await saveCurrent()
  // 新乐谱放进当前乐谱所在的文件夹
  const cur = currentId != null ? await getProject(currentId) : null
  const p = { name: t('Untitled'), code: twinkleTemplate, mtime: Date.now() }
  if (cur?.folder) p.folder = cur.folder
  const id = await putProject(p)
  currentId = id
  currentDemo = null
  setCode(twinkleTemplate)
  renderDemoList()
  await refreshList()
}

const TAB_ON = 'w-7 h-7 flex items-center justify-center bg-gray-200'
const TAB_OFF = 'w-7 h-7 flex items-center justify-center hover:bg-gray-100'
const TABS = ['files', 'demos', 'env', 'export', 'settings']
function setTab(tab) {
  for (const t of TABS) $('tab-' + t).className = t === tab ? TAB_ON : TAB_OFF
  $('file-list').style.display = tab === 'files' ? '' : 'none'
  $('btn-new').style.display = tab === 'files' ? '' : 'none'
  $('demo-list').style.display = tab === 'demos' ? '' : 'none'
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

// 等正在进行的渲染（比如鼠标移到顶栏触发的）结束，代码改过就重新渲染。成功返回 true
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
    const midi = { midi: ['bend', ''], mpe: ['mpe', ' (MPE)'], mts: ['mts', ' (MTS)'], '12edo': ['12edo', ' (12edo)'] }[kind]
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

document.addEventListener('pointerdown', () => $('ctxmenu').classList.add('hidden'))
$('ctx-delete').onpointerdown = async (e) => {
  if (e.button !== 0) return
  $('ctxmenu').classList.add('hidden')
  if (ctxTargetId == null) return
  const p = await getProject(ctxTargetId)
  if (!p) return
  if (!confirm(t('Delete "{name}"?', { name: p.name }))) return
  await deleteProject(ctxTargetId)
  if (ctxTargetId === currentId) {
    currentId = null
    const rest = await listProjects()
    if (rest.length === 0) {
      const id = await putProject({ name: t('Twinkle Twinkle Little Star'), code: twinkleTemplate, mtime: Date.now() })
      currentId = id
      setCode(twinkleTemplate)
    } else {
      currentId = rest[0].id
      setCode(rest[0].code)
    }
  }
  await refreshList()
}
$('ctx-move').onpointerdown = async (e) => {
  if (e.button !== 0) return
  $('ctxmenu').classList.add('hidden')
  if (ctxTargetId == null) return
  const p = await getProject(ctxTargetId)
  if (!p) return
  const names = await folderNames()
  const msg = t('Move "{name}" to folder (type a new name to create one, leave empty for no folder):', { name: p.name }) +
    (names.length ? '\n' + t('Existing folders: ') + names.join(', ') : '')
  const input = prompt(msg, p.folder || '')
  if (input == null) return
  const to = input.trim()
  if (to === (p.folder || '')) return
  if (to) p.folder = to
  else delete p.folder
  await putProject(p)
  await refreshList()
}
$('ctx-rename').onpointerdown = async (e) => {
  if (e.button !== 0) return
  $('ctxmenu').classList.add('hidden')
  if (ctxTargetId == null) return
  const p = await getProject(ctxTargetId)
  if (!p) return
  const name = prompt(t('New name:'), p.name)
  if (!name || name === p.name) return
  p.name = name
  p.mtime = Date.now()
  await putProject(p)
  await refreshList()
}

const openPractice = initPractice($('practice'))
$('btn-practice').onpointerdown = (e) => {
  if (e.button !== 0) return
  if (player.isPlaying()) {
    player.pause()
    syncPlayBtn()
  }
  openPractice()
}

const openVis = initVis($('vis'), { getRender: () => lastRender, player, onToggle: togglePlay })
$('btn-vis').onpointerdown = async (e) => {
  if (e.button !== 0) return
  if (await ensureRendered()) openVis()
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
  if (dirty && settings.hoverRender && !rendering) doRender()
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
    if (!player.isPlaying() && $('btn-play').textContent !== '▶') syncPlayBtn()
  }
  updateHighlight()
  requestAnimationFrame(uiLoop)
}
uiLoop()

setWaveMode(settings.waveMode)
window.addEventListener('beforeunload', saveCurrent)

init().then(() => {
  window.__READY = true
  doRender()
})

window.__render = doRender
window.__schedule = () => playSchedule
window.__getStatus = () => $('status').textContent + '|' + $('error').textContent
window.__player = player
window.__editor = editor
