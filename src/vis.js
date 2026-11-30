// Visualization: a piano roll that covers the code editor; the play button and progress bar in the top bar still work. The vertical axis is pitch (log scale), one light bar per note.
// On the playhead line each sounding note gets a dot, with its ratio to the tonic on the left and the ratio between neighboring notes on the right (red if too complex).
// Click or drag the roll to seek
import { SR } from './engine.js'
import { fmtRatio, withAudibleSpan, tooComplex } from './quiz.js'
import { t } from './i18n.js'

const BEFORE = 2 // seconds shown left of the playhead
const AFTER = 6 // seconds shown right of it

let root = null
let canvas = null
let opts = null
let notes = []
let range = [0, 1]
let shown = null // which render is being drawn; prepare again when the render changes
let dragPos = null // position (seconds) the view is held at while dragging the roll. Playback only seeks on release, to avoid pops from switching audio repeatedly
let showBeats = null // input box at the top right: how many beats each note is shown for, counted from its start; null means automatic

// The span [t0, t1] each note is shown for, counted from its start. In automatic mode it matches the practice page: the note counts as sounding while above 1/4 of its starting loudness,
// no longer than the rendered sound. With a number of beats, each note is shown for that many beats in total, which may be longer than the rendered sound (handy for experimenting),
// but never shorter than its written duration
function prepare(render) {
  shown = render
  const spans = showBeats == null ? withAudibleSpan(render.notes, render.env.decayPerSec)
    : render.notes.map((n) => {
      const t0 = n.start / SR
      return { ...n, t0, t1: t0 + Math.max(n.dur, showBeats * render.beat) }
    })
  notes = spans.map((n) => ({ ...n, y: Math.log2(n.freq) }))
  const ys = notes.map((n) => n.y)
  range = [Math.min(...ys) - 0.15, Math.max(...ys) + 0.15]
}

// Spread a list of label positions so neighbors are at least gap apart (input sorted by y ascending). Push down first, then shift everything up if it runs past the bottom
function spread(ys, gap, H) {
  const out = ys.slice()
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i], out[i - 1] + gap)
  const over = out.length ? out[out.length - 1] - (H - gap / 2) : 0
  if (over > 0) for (let i = 0; i < out.length; i++) out[i] -= over
  for (let i = out.length - 2; i >= 0; i--) out[i] = Math.min(out[i], out[i + 1] - gap)
  return out
}

function label(c, text, x, y, align, color, dpr) {
  c.textAlign = align
  const w = c.measureText(text).width
  c.fillStyle = 'rgba(255,255,255,0.9)'
  c.fillRect(align === 'right' ? x - w - 4 * dpr : x - 4 * dpr, y - 9 * dpr, w + 8 * dpr, 18 * dpr)
  c.fillStyle = color
  c.fillText(text, x, y)
}

function draw() {
  const dpr = window.devicePixelRatio || 1
  const W = Math.round(canvas.clientWidth * dpr)
  const H = Math.round(canvas.clientHeight * dpr)
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W
    canvas.height = H
  }
  const c = canvas.getContext('2d')
  c.fillStyle = '#ffffff'
  c.fillRect(0, 0, W, H)
  const pos = dragPos ?? opts.player.getPos()
  const px = W * BEFORE / (BEFORE + AFTER)
  const xOf = (tm) => px + (tm - pos) / (BEFORE + AFTER) * W
  const yOf = (y) => H - (y - range[0]) / (range[1] - range[0]) * H
  const rowH = Math.max(6 * dpr, Math.min(16 * dpr, H / ((range[1] - range[0]) * 24)))

  // Note rectangles: no text, all in light colors; held notes are a bit darker, ringing ones in between. The line extending from a rectangle is the ringing tail
  const sounding = []
  c.lineWidth = dpr
  for (const n of notes) {
    if (n.t1 < pos - BEFORE || n.t0 > pos + AFTER) continue
    const held = n.t0 <= pos && pos < n.t0 + n.dur
    const ringing = !held && n.t0 <= pos && pos < n.t1
    if (held || ringing) sounding.push({ n, held })
    const x0 = xOf(n.t0)
    const xEnd = xOf(n.t0 + n.dur)
    const w = Math.max(1, xEnd - x0 - dpr)
    const yc = yOf(n.y)
    // Ringing tail: the part after the written duration and before the loudness falls to 1/4, drawn as a line from the right edge of the rectangle, same width and color as the border
    if (n.t1 > n.t0 + n.dur) {
      c.strokeStyle = ringing ? '#8a8a8a' : '#d4d4d4'
      c.beginPath()
      c.moveTo(xEnd - dpr, Math.round(yc) + 0.5 * dpr)
      c.lineTo(xOf(n.t1), Math.round(yc) + 0.5 * dpr)
      c.stroke()
    }
    c.fillStyle = held ? '#c4c4c4' : ringing ? '#e5e5e5' : '#f5f5f5'
    c.strokeStyle = held ? '#8a8a8a' : '#d4d4d4'
    c.fillRect(x0, yc - rowH / 2, w, rowH)
    c.strokeRect(x0, yc - rowH / 2, w, rowH)
  }

  c.strokeStyle = '#dc2626'
  c.lineWidth = 2 * dpr
  c.beginPath()
  c.moveTo(px, 0)
  c.lineTo(px, H)
  c.stroke()

  // Sounding notes (one per pitch, held ones preferred), sorted from high to low pitch (top to bottom on screen)
  const byPitch = new Map()
  for (const s of sounding) {
    const k = fmtRatio(s.n.ratio)
    if (!byPitch.has(k) || s.held) byPitch.set(k, s)
  }
  const ss = [...byPitch.values()].sort((a, b) => b.n.y - a.n.y)

  // Small dots on the playhead line: filled for held notes, hollow for ringing ones
  for (const s of ss) {
    c.beginPath()
    c.arc(px, yOf(s.n.y), 4 * dpr, 0, Math.PI * 2)
    c.fillStyle = s.held ? '#111827' : '#ffffff'
    c.fill()
    c.strokeStyle = '#111827'
    c.lineWidth = 1.5 * dpr
    c.stroke()
  }

  c.font = `bold ${Math.round(14 * dpr)}px ui-monospace, Menlo, monospace`
  c.textBaseline = 'middle'
  const gap = 18 * dpr
  // Notes rounded to an equal temperament (edo set in the score) are not really at the written ratio: prefix them with ~ and do not judge them as too complex by just intonation
  const tempered = (n) => n.edo != null
  // Left: each note's ratio to the tonic
  const ly = spread(ss.map((s) => yOf(s.n.y)), gap, H)
  ss.forEach((s, i) => label(c, (tempered(s.n) ? '~' : '') + fmtRatio(s.n.ratio), px - 10 * dpr, ly[i], 'right', s.held ? '#111827' : '#6b7280', dpr))
  // Right: the ratio between neighboring notes, written between them; red if too complex
  const pairs = []
  for (let i = 1; i < ss.length; i++) pairs.push([ss[i].n, ss[i - 1].n])
  const ry = spread(pairs.map(([a, b]) => (yOf(a.y) + yOf(b.y)) / 2), gap, H)
  pairs.forEach(([a, b], i) => {
    const tp = tempered(a) || tempered(b)
    const red = !tp && tooComplex(a.ratio, b.ratio)
    label(c, (tp ? '~' : '') + fmtRatio(b.ratio / a.ratio), px + 10 * dpr, ry[i], 'left', red ? '#dc2626' : '#111827', dpr)
  })
  c.textAlign = 'left'
}

function loop() {
  if (root.style.display === 'none') return
  const r = opts.getRender()
  if (r && r !== shown && r.notes.length) prepare(r)
  draw()
  requestAnimationFrame(loop)
}

function close() {
  root.style.display = 'none'
}

// Convert an x coordinate on the canvas to time: the inverse of xOf in draw()
function timeAt(clientX) {
  const rect = canvas.getBoundingClientRect()
  const px = rect.width * BEFORE / (BEFORE + AFTER)
  return opts.player.getPos() + (clientX - rect.left - px) / rect.width * (BEFORE + AFTER)
}

// opts: { getRender: () => latest render result, player, onToggle: () => play or pause }
export function initVis(rootEl, o) {
  root = rootEl
  opts = o
  root.style.display = 'none'
  root.innerHTML = ''
  const top = document.createElement('div')
  top.className = 'absolute top-2 right-2 flex items-center gap-2 z-10'
  const showBox = document.createElement('label')
  showBox.className = 'flex items-center gap-1 px-2 h-9 border border-gray-500 rounded-lg bg-white text-sm'
  showBox.title = t('How long each note is shown, counted from its start, never shorter than its written duration. Leave empty for automatic: until the note decays to 1/4 of its loudness')
  const input = document.createElement('input')
  // A text box instead of type=number: number inputs get up and down arrows in Firefox and other browsers. inputMode brings up a numeric keyboard on phones
  input.type = 'text'
  input.inputMode = 'decimal'
  input.placeholder = t('auto')
  input.className = 'w-14 px-1 border border-gray-300 rounded text-right'
  input.oninput = () => {
    const v = parseFloat(input.value)
    showBeats = input.value === '' || !(v >= 0) ? null : v
    if (shown) prepare(shown)
  }
  showBox.append(t('Shown for'), input, t('beats'))
  top.append(showBox)
  const mk = (text, fn, title) => {
    const b = document.createElement('button')
    b.className = 'w-9 h-9 flex items-center justify-center border border-gray-500 rounded-lg bg-white hover:bg-black hover:text-white'
    b.textContent = text
    b.title = title
    b.onclick = fn
    top.append(b)
  }
  mk('✕', close, t('Back to code (Esc)'))
  canvas = document.createElement('canvas')
  canvas.className = 'w-full h-full block cursor-pointer touch-none'
  root.append(canvas, top)
  // Click to seek. When dragging, the distance dragged turns into time moving back or forward (like dragging the roll itself).
  // Like the progress bar in the top bar: dragging only moves the view, and it seeks once on release
  let drag = null
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId)
    drag = { x: e.clientX, t: opts.player.getPos(), moved: false }
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return
    const dx = e.clientX - drag.x
    if (Math.abs(dx) > 4) drag.moved = true
    if (drag.moved) dragPos = Math.max(0, drag.t - dx / canvas.clientWidth * (BEFORE + AFTER))
  })
  canvas.addEventListener('pointerup', (e) => {
    if (!drag) return
    const to = drag.moved ? dragPos : Math.max(0, timeAt(e.clientX))
    drag = null
    dragPos = null
    opts.player.seek(to)
  })
  canvas.addEventListener('pointercancel', () => {
    drag = null
    dragPos = null
  })
  document.addEventListener('keydown', (e) => {
    if (root.style.display === 'none') return
    // While the practice page is on top, keys belong to it. Otherwise space would play the whole piece behind it and Esc would close both layers.
    // The practice page handles keys first and calls preventDefault on the ones it uses. After it closes itself on Esc it no longer looks open here, so check both
    if (e.defaultPrevented || document.getElementById('practice')?.style.display !== 'none') return
    if (e.target === input) { // while typing in the input, space does not play and Esc only leaves the input
      if (e.key === 'Escape' || e.key === 'Enter') input.blur()
      return
    }
    if (e.key === 'Escape') close()
    else if (e.key === ' ') {
      e.preventDefault()
      opts.onToggle()
    }
  })
  // Toggle: clicking the TV button again while it is open goes back to the code
  return function toggle() {
    if (root.style.display !== 'none') return close()
    const r = opts.getRender()
    if (!r || !r.notes.length) return
    prepare(r)
    document.activeElement?.blur() // otherwise keys would go into the editor below
    root.style.display = 'block'
    loop()
  }
}
