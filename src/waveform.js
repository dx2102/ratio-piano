const PLAYED = [209, 213, 219]
const UNPLAYED = [17, 24, 39]

let canvas, ctx, box
let audio = null
let cols = null
let rollNotes = null
let totalSec = 0
let mode = 'peak'
let W = 0, H = 0
let img = null
let imgBase = ''
let imgPlayX = -1

function invalidate() {
  imgBase = ''
}

export function initWave(canvasEl, boxEl) {
  canvas = canvasEl
  ctx = canvas.getContext('2d')
  box = boxEl
  const ro = new ResizeObserver(() => {
    resize()
    recompute()
    invalidate()
    draw(0)
  })
  ro.observe(box)
  resize()
}

function resize() {
  const dpr = window.devicePixelRatio || 1
  W = Math.max(1, Math.round(box.clientWidth * dpr))
  H = Math.max(1, Math.round(box.clientHeight * dpr))
  canvas.width = W
  canvas.height = H
}

export function setWaveAudio(a) {
  audio = a
  recompute()
  invalidate()
  draw(0)
}

export function setWaveNotes(ns, secs) {
  totalSec = secs
  if (!ns || !ns.length) {
    rollNotes = null
  } else {
    let lo = Infinity, hi = -Infinity
    for (const n of ns) {
      const p = Math.log2(n.freq)
      if (p < lo) lo = p
      if (p > hi) hi = p
    }
    const span = Math.max(hi - lo, 1e-6)
    rollNotes = ns.map((n) => ({ t0: n.t0, t1: n.t1, p: (Math.log2(n.freq) - lo) / span }))
  }
  invalidate()
  draw(0)
}

export function setWaveMode(m) {
  mode = m
  recompute()
  invalidate()
  draw(0)
}

function recompute() {
  if (!audio || !audio.length) { cols = null; return }
  const top = new Float32Array(W)
  const bot = new Float32Array(W)
  const step = audio.length / W
  let gmax = 0
  for (let x = 0; x < W; x++) {
    const a = Math.floor(x * step)
    const b = Math.max(a + 1, Math.min(audio.length, Math.floor((x + 1) * step)))
    if (mode === 'rms') {
      let s = 0
      for (let i = a; i < b; i++) s += audio[i] * audio[i]
      const r = Math.sqrt(s / (b - a))
      top[x] = r
      bot[x] = r
    } else {
      let mn = audio[a], mx = audio[a]
      for (let i = a; i < b; i++) {
        const v = audio[i]
        if (v < mn) mn = v
        if (v > mx) mx = v
      }
      top[x] = mx > 0 ? mx : 0
      bot[x] = mn < 0 ? -mn : 0
    }
    if (top[x] > gmax) gmax = top[x]
    if (bot[x] > gmax) gmax = bot[x]
  }
  if (gmax > 0) {
    for (let x = 0; x < W; x++) { top[x] /= gmax; bot[x] /= gmax }
  }
  cols = { top, bot }
}

function paintFull(playX) {
  const d = img.data
  for (let i = 0; i < d.length; i += 4) { d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = 255 }
  if (mode === 'roll') {
    if (!rollNotes || !(totalSec > 0)) return paintEmpty()
    const th = Math.max(2, Math.round(H / 24))
    for (const n of rollNotes) {
      const x0 = Math.max(0, Math.floor(n.t0 / totalSec * W))
      const x1 = Math.min(W, Math.max(x0 + 1, Math.floor(n.t1 / totalSec * W)))
      const y0 = Math.round((1 - n.p) * (H - th))
      for (let x = x0; x < x1; x++) {
        const col = x < playX ? PLAYED : UNPLAYED
        for (let y = y0; y < y0 + th; y++) {
          const o = (y * W + x) * 4
          d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]
        }
      }
    }
  } else {
    if (!cols) return paintEmpty()
    const c = (H - 1) / 2
    for (let x = 0; x < W; x++) {
      const col = x < playX ? PLAYED : UNPLAYED
      let y0 = Math.round(c - cols.top[x] * c)
      let y1 = Math.round(c + cols.bot[x] * c)
      if (y1 <= y0) y1 = y0 + 1
      for (let y = y0; y < y1; y++) {
        const o = (y * W + x) * 4
        d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]
      }
    }
  }
}

function paintEmpty() {
  const d = img.data
  const y = Math.floor(H / 2)
  for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4
    d[o] = 229; d[o + 1] = 229; d[o + 2] = 229
  }
}

function recolor(x0, x1, playX) {
  const d = img.data
  for (let y = 0; y < H; y++) {
    let o = (y * W + x0) * 4
    for (let x = x0; x < x1; x++, o += 4) {
      if (d[o] !== 255 || d[o + 1] !== 255 || d[o + 2] !== 255) {
        const c = x < playX ? PLAYED : UNPLAYED
        d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]
      }
    }
  }
}

export function draw(frac) {
  if (!ctx) return
  const hasData = mode === 'roll' ? !!(rollNotes && totalSec > 0) : !!cols
  const playX = hasData ? Math.floor(frac * W) : -1
  const base = mode + ',' + W + ',' + H + ',' + (hasData ? 1 : 0)
  if (base === imgBase && img) {
    if (playX === imgPlayX) return
    const x0 = Math.max(0, Math.min(playX, imgPlayX))
    const x1 = Math.min(W, Math.max(playX, imgPlayX))
    imgPlayX = playX
    if (x1 > x0) {
      recolor(x0, x1, playX)
      ctx.putImageData(img, 0, 0, x0, 0, x1 - x0, H)
    }
    return
  }
  imgBase = base
  imgPlayX = playX
  img = ctx.createImageData(W, H)
  paintFull(playX)
  ctx.putImageData(img, 0, 0)
}
