import '@unocss/reset/tailwind.css'
import 'virtual:uno.css'
import {
  EditorView, keymap, lineNumbers, highlightActiveLineGutter, highlightSpecialChars,
  drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightActiveLine,
} from '@codemirror/view'
import { EditorState, Prec } from '@codemirror/state'
import { history, defaultKeymap, historyKeymap } from '@codemirror/commands'
import { indentOnInput, syntaxHighlighting, defaultHighlightStyle, bracketMatching } from '@codemirror/language'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { javascript } from '@codemirror/lang-javascript'
import { setDiagnostics } from '@codemirror/lint'
import { runUserCode, renderScore } from './engine.js'
import { listProjects, getProject, putProject, deleteProject } from './db.js'
import { BACH_TEMPLATE, BACH_CMAJOR_TEMPLATE, STARTER_TEMPLATE } from './template.js'
import { initWave, setWaveAudio, setWaveMode, draw } from './waveform.js'
import * as player from './player.js'

const $ = (id) => document.getElementById(id)

const settings = Object.assign(
  { waveMode: 'peak', hoverRender: true },
  JSON.parse(localStorage.getItem('ratio-music-settings') || '{}'),
)
function saveSettings() {
  localStorage.setItem('ratio-music-settings', JSON.stringify(settings))
}

let currentId = null
let dirty = false
let saveTimer = null
let rendering = false
let dragging = false
let dragFrac = 0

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
  keymap.of([...defaultKeymap, ...searchKeymap, ...historyKeymap]),
  javascript(),
  EditorView.updateListener.of((u) => {
    if (u.docChanged) {
      dirty = true
      scheduleSave()
    }
  }),
  EditorView.theme({
    '&': { height: '100%', fontSize: '1.125rem', backgroundColor: '#ffffff' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
    '.cm-gutters': { backgroundColor: '#fafafa', color: '#a3a3a3' },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 6px 0 10px' },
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

function fmtAgo(t) {
  const d = Date.now() - t
  if (d < 60e3) return '刚刚'
  if (d < 3600e3) return Math.floor(d / 60e3) + ' 分钟前'
  if (d < 86400e3) return Math.floor(d / 3600e3) + ' 小时前'
  if (d < 7 * 86400e3) return Math.floor(d / 86400e3) + ' 天前'
  return new Date(t).toLocaleDateString()
}

function fmtClock(s) {
  s = Math.max(0, Math.floor(s))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

let ctxTargetId = null

async function refreshList() {
  const projects = await listProjects()
  const ul = $('file-list')
  ul.innerHTML = ''
  for (const p of projects) {
    const li = document.createElement('li')
    li.className = 'px-3 py-2 cursor-pointer border-b border-gray-100 ' +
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
      m.style.left = Math.min(e.clientX, window.innerWidth - 130) + 'px'
      m.style.top = Math.min(e.clientY, window.innerHeight - 90) + 'px'
    }
    ul.appendChild(li)
  }
}

async function openProject(id) {
  if (id === currentId) return
  await saveCurrent()
  const p = await getProject(id)
  if (!p) return
  currentId = id
  setCode(p.code)
  clearTimeout(saveTimer)
  await refreshList()
}

async function init() {
  let projects = await listProjects()
  if (projects.length === 0) {
    await putProject({ name: '巴赫 C 小调前奏曲（纯律）', code: BACH_TEMPLATE, mtime: Date.now() })
    projects = await listProjects()
  }
  const VAR_NAMES = /^(base_freq|beat_duration|edo|song|wavetables|sustain_beats|decay_per_second|attack_cycles|release_beats|accent|final_fade_notes)(\s*=)/gm
  let migrated = false
  for (const p of projects) {
    let code = p.code
    if (p.name === '巴赫 C 小调前奏曲（纯律）' && !code.includes('let base_freq')) {
      code = BACH_TEMPLATE
    } else if (p.name === '巴赫 C 大调前奏曲（纯律）' && !code.includes('let base_freq')) {
      code = BACH_CMAJOR_TEMPLATE
    } else {
      code = code.replace(VAR_NAMES, 'let $1$2')
    }
    if (code === p.code) continue
    p.code = code
    p.mtime = Date.now()
    await putProject(p)
    migrated = true
  }
  if (migrated) projects = await listProjects()
  const cmajorName = '巴赫 C 大调前奏曲（纯律）'
  if (!projects.some((p) => p.name === cmajorName)) {
    await putProject({ name: cmajorName, code: BACH_CMAJOR_TEMPLATE, mtime: Date.now() })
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
  cancelLoop()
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
    const { audio } = await renderScore(vars)
    player.loadAudio(audio)
    setWaveAudio(audio)
    syncPlayBtn()
    editor.dispatch(setDiagnostics(editor.state, []))
    dirty = false
    setStatus('✓ ' + ((performance.now() - t0) / 1000).toFixed(2) + 's')
  } catch (e) {
    const dt = ((performance.now() - t0) / 1000).toFixed(2)
    if (e instanceof SyntaxError && typeof e.pos === 'number') {
      const pos = Math.min(e.pos, editor.state.doc.length)
      editor.dispatch(setDiagnostics(editor.state, [{
        from: pos,
        to: Math.min(pos + 1, editor.state.doc.length),
        severity: 'error',
        message: e.message,
      }]))
      const line = e.loc ? '第 ' + e.loc.line + ' 行：' : ''
      setStatus('✗ ' + dt + 's', line + '语法错误 ' + e.message)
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

$('btn-play').onpointerdown = (e) => {
  if (e.button !== 0) return
  cancelLoop()
  if (player.isPlaying()) player.pause()
  else player.play()
  syncPlayBtn()
}
let loopTimer = null
function cancelLoop() {
  clearTimeout(loopTimer)
}
player.setOnEnd(() => {
  syncPlayBtn()
  cancelLoop()
  loopTimer = setTimeout(() => {
    if (player.hasAudio() && !player.isPlaying()) {
      player.play()
      syncPlayBtn()
    }
  }, 1000)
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
  const id = await putProject({ name: '未命名乐谱', code: STARTER_TEMPLATE, mtime: Date.now() })
  currentId = id
  setCode(STARTER_TEMPLATE)
  await refreshList()
}

const TAB_ON = 'w-7 h-7 flex items-center justify-center bg-gray-200'
const TAB_OFF = 'w-7 h-7 flex items-center justify-center hover:bg-gray-100'
function setTab(tab) {
  const files = tab === 'files'
  $('tab-files').className = files ? TAB_ON : TAB_OFF
  $('tab-settings').className = files ? TAB_OFF : TAB_ON
  $('file-list').style.display = files ? '' : 'none'
  $('btn-new').style.display = files ? '' : 'none'
  $('settings').style.display = files ? 'none' : 'flex'
}
$('tab-files').onpointerdown = () => setTab('files')
$('tab-settings').onpointerdown = () => setTab('settings')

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

document.addEventListener('pointerdown', () => $('ctxmenu').classList.add('hidden'))
$('ctx-delete').onpointerdown = async (e) => {
  if (e.button !== 0) return
  $('ctxmenu').classList.add('hidden')
  if (ctxTargetId == null) return
  const p = await getProject(ctxTargetId)
  if (!p) return
  if (!confirm('删除「' + p.name + '」？')) return
  await deleteProject(ctxTargetId)
  if (ctxTargetId === currentId) {
    currentId = null
    const rest = await listProjects()
    if (rest.length === 0) {
      const id = await putProject({ name: '未命名乐谱', code: STARTER_TEMPLATE, mtime: Date.now() })
      currentId = id
      setCode(STARTER_TEMPLATE)
    } else {
      currentId = rest[0].id
      setCode(rest[0].code)
    }
  }
  await refreshList()
}
$('ctx-rename').onpointerdown = async (e) => {
  if (e.button !== 0) return
  $('ctxmenu').classList.add('hidden')
  if (ctxTargetId == null) return
  const p = await getProject(ctxTargetId)
  if (!p) return
  const name = prompt('新名字：', p.name)
  if (!name || name === p.name) return
  p.name = name
  p.mtime = Date.now()
  await putProject(p)
  await refreshList()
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
  cancelLoop()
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

function uiLoop() {
  const dur = player.getDuration()
  if (dur > 0) {
    const frac = dragging ? dragFrac : player.getPos() / dur
    draw(frac)
    const shown = dragging ? dragFrac * dur : player.getPos()
    $('time').textContent = fmtClock(shown) + ' / ' + fmtClock(dur)
    if (!player.isPlaying() && $('btn-play').textContent !== '▶') syncPlayBtn()
  }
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
window.__getStatus = () => $('status').textContent + '|' + $('error').textContent
window.__player = player
