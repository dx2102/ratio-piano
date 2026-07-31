const PLAYED = [209, 213, 219]
const UNPLAYED = [17, 24, 39]

let canvas, ctx, box
let audio = null
let cols = null
let rollNotes = null
let totalSec = 0
let mode = 'peak'
let W = 0, H = 0
let lastKey = ''

export function initWave(canvasEl, boxEl) {
  canvas = canvasEl
  ctx = canvas.getContext('2d')
  box = boxEl
  const ro = new ResizeObserver(() => {
    resize()
    recompute()
    lastKey = ''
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
  lastKey = ''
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
  lastKey = ''
  draw(0)
}

export function setWaveMode(m) {
  mode = m
  recompute()
  lastKey = ''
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

function drawRoll(playX) {
  const img = ctx.createImageData(W, H)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) { d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = 255 }
  if (rollNotes && totalSec > 0) {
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
    const y = Math.floor(H / 2)
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4
      d[o] = 229; d[o + 1] = 229; d[o + 2] = 229
    }
  }
  ctx.putImageData(img, 0, 0)
}

export function draw(frac) {
  if (!ctx) return
  if (mode === 'roll') {
    const playX = rollNotes ? Math.floor(frac * W) : -1
    const key = 'roll,' + W + ',' + H + ',' + playX + ',' + (rollNotes ? rollNotes.length : 0)
    if (key === lastKey) return
    lastKey = key
    drawRoll(playX)
    return
  }
  const playX = cols ? Math.floor(frac * W) : -1
  const key = mode + ',' + W + ',' + H + ',' + playX + ',' + (cols ? 1 : 0)
  if (key === lastKey) return
  lastKey = key

  const img = ctx.createImageData(W, H)
  const d = img.data
  for (let i = 3; i < d.length; i += 4) d[i] = 255
  for (let i = 0; i < d.length; i += 4) { d[i] = 255; d[i + 1] = 255; d[i + 2] = 255 }

  if (cols) {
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
  } else {
    const y = Math.floor(H / 2)
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4
      d[o] = 229; d[o + 1] = 229; d[o + 2] = 229
    }
  }
  ctx.putImageData(img, 0, 0)
}
