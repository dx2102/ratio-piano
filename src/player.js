import { SR } from './engine.js'

const FADE = 0.008

let ctx = null
let buf = null
let active = null
let playing = false
let offset = 0
let onEnd = null
let volume = 1

function ensureCtx() {
  if (!ctx) ctx = new AudioContext({ sampleRate: SR })
  if (ctx.state === 'suspended') ctx.resume()
}

function stopActive() {
  if (!active || !ctx) { active = null; return }
  const { src, g } = active
  active = null
  const now = ctx.currentTime
  g.gain.cancelScheduledValues(now)
  g.gain.setValueAtTime(g.gain.value, now)
  g.gain.linearRampToValueAtTime(0, now + FADE)
  src.stop(now + FADE + 0.01)
}

function startSrc(at) {
  const src = ctx.createBufferSource()
  src.buffer = buf
  const g = ctx.createGain()
  src.connect(g)
  g.connect(ctx.destination)
  const now = ctx.currentTime
  g.gain.setValueAtTime(0, now)
  g.gain.linearRampToValueAtTime(volume, now + FADE)
  stopActive()
  const me = { src, g, t0: now, at }
  active = me
  src.onended = () => {
    if (active === me && playing) {
      playing = false
      active = null
      offset = 0
      if (onEnd) onEnd()
    }
  }
  src.start(now, at)
}

export function setOnEnd(fn) {
  onEnd = fn
}

// 0 mutes the built-in sound (used while sending MIDI to another synth), 1 is normal
export function setVolume(v) {
  volume = v
  if (active && ctx) active.g.gain.setTargetAtTime(v, ctx.currentTime, FADE)
}

export function loadAudio(f64) {
  if (playing) {
    playing = false
    stopActive()
  } else {
    stopActive()
  }
  let peak = 0
  for (let i = 0; i < f64.length; i++) {
    const a = f64[i] < 0 ? -f64[i] : f64[i]
    if (a > peak) peak = a
  }
  const k = peak > 0 ? 1 / peak : 0
  buf = new AudioBuffer({ length: f64.length, sampleRate: SR, numberOfChannels: 1 })
  const ch = buf.getChannelData(0)
  for (let i = 0; i < f64.length; i++) ch[i] = f64[i] * k
  offset = 0
}

export function hasAudio() {
  return buf != null
}

export function isPlaying() {
  return playing
}

export function getDuration() {
  return buf ? buf.duration : 0
}

export function getPos() {
  if (playing && active && ctx) {
    return Math.min(active.at + (ctx.currentTime - active.t0), buf.duration)
  }
  return offset
}

export function play() {
  if (!buf) return
  ensureCtx()
  if (offset >= buf.duration - 0.02) offset = 0
  playing = true
  startSrc(offset)
}

export function pause() {
  if (!playing) return
  offset = getPos()
  playing = false
  stopActive()
}

export function seek(t) {
  if (!buf) return
  t = Math.max(0, Math.min(t, buf.duration - 0.01))
  offset = t
  if (playing) {
    ensureCtx()
    startSrc(t)
  }
}
