// 可视化：盖住代码编辑器的卷帘，顶栏的播放键和进度条照常能用。纵轴是音高（对数），每个音一条淡色横条。
// 播放线上给每个正在响的音画一个圆点，左边写它相对主音的比例，右边写相邻两个音的比例（太复杂的用红色）。
// 在卷帘上点击或拖动可以定位
import { SR } from './engine.js'
import { fmtRatio, withAudibleSpan, tooComplex } from './quiz.js'
import { t } from './i18n.js'

const BEFORE = 2 // 播放头左边显示几秒
const AFTER = 6 // 右边显示几秒

let root = null
let canvas = null
let opts = null
let notes = []
let range = [0, 1]
let shown = null // 当前画的是哪次渲染的结果，渲染结果换了就重新准备
let dragPos = null // 正在拖卷帘时画面停在的位置（秒）；拖动中不定位播放，松手才定位，免得反复切音频产生爆音
let showBeats = null // 右上角输入框：每个音从开头算起一共显示几拍；null 表示自动

// 每个音显示的时间段 [t0, t1]，都从音符开头算起。自动时和练习页一样：响度还剩开头的 1/4 以上都算在响，
// 不超过实际渲染的长度；输入了拍数就是一共显示这么多拍，可以比实际渲染的声音长（方便试验），
// 比乐谱时值短时按乐谱时值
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

// 把一串标签的纵坐标错开，相邻两个至少差 gap（输入按 y 从小到大排好）。先往下推，超出底边再整体往上挪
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

  // 音符矩形：不写字，颜色都很淡；正在按着的深一点，还在响的余音次之。矩形后面伸出去的线是余音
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
    // 余音尾巴：乐谱时值结束后、响度降到 1/4 之前的那段，画成从矩形右边伸出去的线，粗细和颜色同边框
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

  // 正在响的音（同一个音高只算一次，同按优先），按音高从高到低（屏幕从上到下）排
  const byPitch = new Map()
  for (const s of sounding) {
    const k = fmtRatio(s.n.ratio)
    if (!byPitch.has(k) || s.held) byPitch.set(k, s)
  }
  const ss = [...byPitch.values()].sort((a, b) => b.n.y - a.n.y)

  // 播放线上的小圆点：实心是按着的，空心是余音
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
  // 按平均律取整的音（乐谱里开了 edo）实际不是写下的比例：前面加 ~，也不按纯律判断太复杂
  const tempered = (n) => n.edo != null
  // 左边：每个音相对主音的比例
  const ly = spread(ss.map((s) => yOf(s.n.y)), gap, H)
  ss.forEach((s, i) => label(c, (tempered(s.n) ? '~' : '') + fmtRatio(s.n.ratio), px - 10 * dpr, ly[i], 'right', s.held ? '#111827' : '#6b7280', dpr))
  // 右边：相邻两个音的比例，写在两音中间；太复杂的用红色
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
  top.className = 'absolute top-2 right-2 flex items-center gap-2 z-10'
  const showBox = document.createElement('label')
  showBox.className = 'flex items-center gap-1 px-2 h-9 border border-gray-500 rounded-lg bg-white text-sm'
  showBox.title = t('How long each note is shown, counted from its start, never shorter than its written duration. Leave empty for automatic: until the note decays to 1/4 of its loudness')
  const input = document.createElement('input')
  // 用文本框而不是 type=number：数字框在 Firefox 等浏览器里自带上下箭头。inputmode 让手机弹数字键盘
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
  // 点击定位；按住拖动时，拖过的距离换成时间往回或往前挪（像拖动卷帘本身）。
  // 和顶栏进度条一样：拖动中只移动画面，松手时才定位一次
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
    // 练习页盖在上面时按键归练习页管，不然空格会放背后的整首曲子、Esc 会把两层一起关掉。
    // 练习页的按键处理先执行，处理过的键会 preventDefault；它用 Esc 关掉自己之后，这里就看不出它开过，所以两个都要查
    if (e.defaultPrevented || document.getElementById('practice')?.style.display !== 'none') return
    if (e.target === input) { // 在输入框里打字时空格不播放，Esc 只退出输入框
      if (e.key === 'Escape' || e.key === 'Enter') input.blur()
      return
    }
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
