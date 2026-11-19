// 可视化：盖住代码编辑器的卷帘，顶栏的播放键和进度条照常能用。纵轴是音高（对数），每个音一条横条，
// 写着它在乐谱里的比例；播放头上，同时在响的相邻两个音之间标出它们的音程比例。在卷帘上点击或拖动可以定位
import { fmtRatio, octaveReduce, withAudibleSpan, wolfBetween } from './quiz.js'
import { t } from './i18n.js'

const BEFORE = 2 // 播放头左边显示几秒
const AFTER = 6 // 右边显示几秒

let root = null
let canvas = null
let opts = null
let notes = []
let range = [0, 1]
let shown = null // 当前画的是哪次渲染的结果，渲染结果换了就重新准备

// 和练习页一样：响度还剩开头的 1/4 以上都算在响，分解和弦里前面的音也能连上音程
function prepare(render) {
  shown = render
  notes = withAudibleSpan(render.notes, render.env.decayPerSec).map((n) => ({ ...n, y: Math.log2(n.freq) }))
  const ys = notes.map((n) => n.y)
  range = [Math.min(...ys) - 0.15, Math.max(...ys) + 0.15]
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
  const pos = opts.player.getPos()
  const px = W * BEFORE / (BEFORE + AFTER)
  const xOf = (tm) => px + (tm - pos) / (BEFORE + AFTER) * W
  const yOf = (y) => H - (y - range[0]) / (range[1] - range[0]) * H
  const rowH = Math.max(12 * dpr, Math.min(22 * dpr, H / ((range[1] - range[0]) * 24)))
  c.font = `${Math.round(rowH * 0.75)}px ui-monospace, Menlo, monospace`
  c.textBaseline = 'middle'

  const sounding = []
  for (const n of notes) {
    if (n.t1 < pos - BEFORE || n.t0 > pos + AFTER) continue
    const held = n.t0 <= pos && pos < n.t0 + n.dur
    const ringing = !held && n.t0 <= pos && pos < n.t1
    if (held || ringing) sounding.push(n)
    const x0 = xOf(n.t0)
    const x1 = xOf(n.t0 + n.dur)
    const y = yOf(n.y)
    c.fillStyle = held ? '#111827' : ringing ? '#9ca3af' : '#f3f4f6'
    c.strokeStyle = '#6b7280'
    c.lineWidth = dpr
    c.fillRect(x0, y - rowH / 2, Math.max(1, x1 - x0 - dpr), rowH)
    c.strokeRect(x0, y - rowH / 2, Math.max(1, x1 - x0 - dpr), rowH)
    const label = fmtRatio(n.ratio)
    if (c.measureText(label).width + 4 * dpr < x1 - x0) {
      c.fillStyle = held ? '#ffffff' : '#111827'
      c.fillText(label, x0 + 3 * dpr, y)
    }
  }

  c.strokeStyle = '#dc2626'
  c.lineWidth = 2 * dpr
  c.beginPath()
  c.moveTo(px, 0)
  c.lineTo(px, H)
  c.stroke()

  // 播放头右边，按音高从低到高把相邻两个在响的音的音程写出来（同一个音高只算一次），狼音程用红色
  const byPitch = new Map()
  for (const n of sounding) byPitch.set(fmtRatio(n.ratio), n)
  const ss = [...byPitch.values()].sort((a, b) => a.y - b.y)
  c.font = `bold ${Math.round(14 * dpr)}px ui-monospace, Menlo, monospace`
  for (let i = 1; i < ss.length; i++) {
    const a = ss[i - 1]
    const b = ss[i]
    const iv = b.ratio / a.ratio
    const red = octaveReduce(iv)
    const label = fmtRatio(iv) + (iv > 2 && red > 1 + 1e-9 ? '  (' + fmtRatio(red) + ')' : '')
    const y = (yOf(a.y) + yOf(b.y)) / 2
    const w = c.measureText(label).width
    c.fillStyle = 'rgba(255,255,255,0.85)'
    c.fillRect(px + 6 * dpr, y - 9 * dpr, w + 8 * dpr, 18 * dpr)
    c.fillStyle = wolfBetween(a.ratio, b.ratio) ? '#dc2626' : '#111827'
    c.fillText(label, px + 10 * dpr, y)
  }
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

// 画布上的横坐标换成时间：和 draw() 里的 xOf 互逆
function timeAt(clientX) {
  const rect = canvas.getBoundingClientRect()
  const px = rect.width * BEFORE / (BEFORE + AFTER)
  return opts.player.getPos() + (clientX - rect.left - px) / rect.width * (BEFORE + AFTER)
}

// opts: { getRender: () => 最近一次渲染结果, player, onToggle: () => 播放 / 暂停 }
export function initVis(rootEl, o) {
  root = rootEl
  opts = o
  root.style.display = 'none'
  root.innerHTML = ''
  const top = document.createElement('div')
  top.className = 'absolute top-2 right-2 flex gap-2 z-10'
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
  // 点击定位；按住拖动时，拖过的距离换成时间往回或往前挪（像拖动卷帘本身）
  let drag = null
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId)
    drag = { x: e.clientX, t: opts.player.getPos(), moved: false }
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return
    const dx = e.clientX - drag.x
    if (Math.abs(dx) > 4) drag.moved = true
    if (drag.moved) opts.player.seek(Math.max(0, drag.t - dx / canvas.clientWidth * (BEFORE + AFTER)))
  })
  canvas.addEventListener('pointerup', (e) => {
    if (drag && !drag.moved) opts.player.seek(Math.max(0, timeAt(e.clientX)))
    drag = null
  })
  canvas.addEventListener('pointercancel', () => { drag = null })
  document.addEventListener('keydown', (e) => {
    if (root.style.display === 'none') return
    if (e.key === 'Escape') close()
    else if (e.key === ' ') {
      e.preventDefault()
      opts.onToggle()
    }
  })
  // 打开和关闭切换：开着的时候再点 📺 回到代码
  return function toggle() {
    if (root.style.display !== 'none') return close()
    const r = opts.getRender()
    if (!r || !r.notes.length) return
    prepare(r)
    document.activeElement?.blur() // 不然按键会打进下面的编辑器
    root.style.display = 'block'
    loop()
  }
}
