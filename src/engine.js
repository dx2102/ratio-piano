import { parse } from 'acorn'
import { t } from './i18n.js'

export const SR = 44100
const WT_LEN = 2000
const DECAY_BASE = 4 * SR - 1

// 纯粹的傅里叶求和：wavetable[i] = Σ partials[h] * sin(2π h i / N)，不做任何隐藏缩放。
// 谁的曲子需要谐波衰减（比如 1/h^0.1），自己在算 partials 字典时显式乘上去。
export function buildWavetable(partials) {
  const w = new Float64Array(WT_LEN)
  for (const k in partials) {
    const h = +k
    const a = partials[k]
    for (let i = 0; i < WT_LEN; i++) {
      w[i] += a * Math.sin(2 * Math.PI * h * i / (WT_LEN - 1))
    }
  }
  return w
}

export function shiftPitch(part, multiple) {
  return part.map((it) => {
    if (typeof it === 'number') return it * multiple
    if (Array.isArray(it) && it.length >= 2) return it.map((x) => x * multiple)
    return it
  })
}

export function toEdo(part, edo) {
  const f = (x) => x === 0 ? 0 : Math.pow(2, Math.round(Math.log2(x) * edo) / edo)
  return part.map((it) => {
    if (typeof it === 'number') return f(it)
    if (Array.isArray(it) && it.length >= 2) return it.map(f)
    return it
  })
}

let _defaultWt = null
function defaultWavetable() {
  if (_defaultWt) return _defaultWt
  const piano = {}
  for (let i = 1; i < 13; i++) piano[i] = Math.pow(0.5, i)
  for (let i = 1; i < 13; i += 2) piano[i] += Math.pow(0.6, i)
  let s = 0
  for (const k in piano) s += piano[k]
  for (const k in piano) piano[k] /= s
  for (const k in piano) piano[k] /= Math.pow(+k, 0.1)
  _defaultWt = buildWavetable(piano)
  return _defaultWt
}

export function parseCheck(code) {
  parse(code, { ecmaVersion: 'latest' })
}

function findSongNode(node) {
  if (!node || typeof node !== 'object') return null
  if (node.type === 'VariableDeclarator' && node.id && node.id.name === 'song' &&
      node.init && node.init.type === 'ArrayExpression') {
    return node.init
  }
  for (const k in node) {
    if (k === 'type' || k === 'start' || k === 'end') continue
    const v = node[k]
    if (Array.isArray(v)) {
      for (const c of v) {
        const r = findSongNode(c)
        if (r) return r
      }
    } else if (v && typeof v === 'object' && typeof v.type === 'string') {
      const r = findSongNode(v)
      if (r) return r
    }
  }
  return null
}

export function songLocations(code) {
  let songNode
  try {
    songNode = findSongNode(parse(code, { ecmaVersion: 'latest' }))
  } catch {
    return null
  }
  if (!songNode) return null
  return songNode.elements.map((partNode) => {
    if (!partNode || partNode.type !== 'ArrayExpression') return null
    return partNode.elements.map((el) => (el ? [el.start, el.end] : null))
  })
}

export function runUserCode(code) {
  parseCheck(code)
  const names = ['song', 'base_freq', 'beat_duration', 'wavetables', 'edo',
    'sustain_beats', 'decay_per_second', 'attack_cycles', 'release_beats', 'accent', 'final_fade_notes']
  const tail = '\n;return {' +
    names.map((n) => n + ': typeof ' + n + ' == "undefined" ? undefined : ' + n).join(',') + '}'
  const fn = new Function('buildWavetable', 'shiftPitch', 'toEdo', '"use strict";\n' + code + tail)
  return fn(buildWavetable, shiftPitch, toEdo)
}

function approx(ratio, edo) {
  if (edo == null) return ratio
  const semitone = Math.round(Math.log2(ratio) * edo)
  return Math.pow(2, semitone / edo)
}

function distMultiple(x, n) {
  const r = ((x % n) + n) % n
  return Math.min(r, n - r)
}

function planNotes(song, opt) {
  const { baseFreq, beat, edo, sustainBeats, accentOn, finalFadeNotes } = opt
  const notes = []
  let maxEnd = 0
  for (let p = 0; p < song.length; p++) {
    const part = song[p]
    if (!Array.isArray(part)) throw new Error(t('song 的第 {n} 个声部不是数组', { n: p + 1 }))
    let now = 0
    let duration = beat
    for (let i = 0; i < part.length; i++) {
      let item = part[i]
      const where = t('第 {p} 声部第 {i} 项', { p: p + 1, i: i + 1 })
      if (Array.isArray(item) && item.length === 1) {
        if (typeof item[0] !== 'number' || !isFinite(item[0])) {
          throw new Error(where + t('的时值标记是 {v}，检查一下附近是不是漏了逗号', { v: String(item[0]) }))
        }
        duration = item[0] * beat
        continue
      }
      if (item !== null && typeof item === 'object' && !Array.isArray(item)) continue
      if (item === undefined || (typeof item === 'number' && !isFinite(item))) {
        throw new Error(where + t(' 是 {v}，检查一下附近是不是漏了逗号', { v: String(item) }))
      }
      if (typeof item === 'number') item = [item]
      if (!Array.isArray(item)) throw new Error(where + t(' 不是数字或数组'))
      for (const ratio of item) {
        if (typeof ratio !== 'number' || !isFinite(ratio)) {
          throw new Error(where + t(' 包含 {v}，检查一下附近是不是漏了逗号', { v: String(ratio) }))
        }
        if (ratio === 0) continue
        if (ratio < 0) throw new Error(where + t(' 是负数'))
        const noteDur = duration + sustainBeats * beat
        const freq = baseFreq * approx(ratio, edo)
        if (freq > 220 * 16) {
          throw new Error(where + t('：频率 {f} Hz 超过上限 3520 Hz', { f: freq.toFixed(1) }))
        }
        const nSamp = Math.floor(SR * noteDur)
        let gain = 1
        if (accentOn) {
          const bpos = now / beat
          if (distMultiple(bpos, 8) <= 0.01) gain = 1.5
          else if (distMultiple(bpos, 4) <= 0.01) gain = 1.25
        }
        if (finalFadeNotes > 0) {
          const dist = (part.length - i) / finalFadeNotes
          if (dist <= 1) gain *= (dist + 0.7) / 2
        }
        const start = Math.floor(SR * now)
        notes.push({ part: p, item: i, dur: duration, freq, nSamp, gain, start })
        if (start + nSamp > maxEnd) maxEnd = start + nSamp
      }
      now += duration
    }
  }
  return { notes, total: maxEnd + Math.floor(SR * 0.5) }
}

function padWt(src) {
  const L = src.length
  const w = new Float64Array(L + 1)
  for (let i = 0; i < L; i++) w[i] = src[i]
  w[L] = src[0]
  return w
}

function getEnv(cache, n, attack, release, decayPerSec) {
  const key = n + ':' + attack
  let e = cache.get(key)
  if (e) return e
  e = new Float64Array(n)
  const step = Math.pow(decayPerSec, 4 / DECAY_BASE)
  let g = 1
  for (let i = 0; i < n; i++) { e[i] = g; g *= step }
  const a = Math.min(attack, n)
  for (let i = 0; i < a; i++) e[i] *= i / Math.max(1, a - 1)
  const r = Math.min(release, n)
  for (let i = 0; i < r; i++) e[n - r + i] *= 1 - i / Math.max(1, r - 1)
  cache.set(key, e)
  return e
}

export async function renderScore(vars) {
  if (!Array.isArray(vars.song) || vars.song.length === 0 || !Array.isArray(vars.song[0])) {
    throw new Error(t('需要定义 song = [[...], ...]（每个内层数组是一个声部）'))
  }
  const opt = {
    baseFreq: vars.base_freq ?? 220 * Math.pow(2, 3 / 12),
    beat: vars.beat_duration ?? 0.144,
    edo: vars.edo ?? null,
    sustainBeats: vars.sustain_beats ?? 2,
    accentOn: vars.accent ?? false,
    finalFadeNotes: vars.final_fade_notes ?? 0,
  }
  const decayPerSec = vars.decay_per_second ?? 0.02
  const attackCycles = vars.attack_cycles ?? null
  const release = vars.release_beats != null ? Math.round(vars.release_beats * opt.beat * SR) : 1000

  let wts = vars.wavetables
  if (!wts || !wts.length) wts = [defaultWavetable()]
  wts = wts.map(padWt)

  const plan = planNotes(vars.song, opt)
  const audio = new Float64Array(plan.total)
  const envCache = new Map()

  const mc = new MessageChannel()
  const tick = () => new Promise((r) => { mc.port1.onmessage = r; mc.port2.postMessage(0) })
  try {
    let done = 0
    for (const nt of plan.notes) {
      const wt = wts[nt.part % wts.length]
      const L = wt.length - 1
      const attack = attackCycles != null
        ? Math.max(1, Math.round(SR / nt.freq * attackCycles))
        : 50
      const env = getEnv(envCache, nt.nSamp, attack, release, decayPerSec)
      const inc = L * nt.freq / SR
      const start = nt.start
      const acc = nt.gain
      const n = nt.nSamp
      let ph = 0
      for (let i = 0; i < n; i++) {
        const i0 = ph | 0
        const a = wt[i0]
        audio[start + i] += (a + (ph - i0) * (wt[i0 + 1] - a)) * env[i] * acc
        ph += inc
        if (ph >= L) ph -= L
      }
      if (++done % 50 === 0) await tick()
    }
  } finally {
    mc.port1.close()
    mc.port2.close()
  }

  const head = Math.min(10000, audio.length)
  for (let i = 0; i < head; i++) audio[i] *= 1.01 - 0.01 * i / 9999
  const tail2 = Math.min(40000, audio.length)
  for (let i = 0; i < tail2; i++) {
    audio[audio.length - tail2 + i] *= 1 - (i + 40000 - tail2) / 39999
  }

  return { audio, notes: plan.notes, noteCount: plan.notes.length, seconds: audio.length / SR }
}

export function encodeWav16(buf) {
  const n = buf.length
  let peak = 0
  for (let i = 0; i < n; i++) {
    const a = buf[i] < 0 ? -buf[i] : buf[i]
    if (a > peak) peak = a
  }
  const k = peak > 0 ? 32767 / peak : 0
  const ab = new ArrayBuffer(44 + n * 2)
  const dv = new DataView(ab)
  const ws = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)) }
  ws(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); ws(8, 'WAVE')
  ws(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true)
  dv.setUint16(22, 1, true); dv.setUint32(24, SR, true); dv.setUint32(28, SR * 2, true)
  dv.setUint16(32, 2, true); dv.setUint16(34, 16, true)
  ws(36, 'data'); dv.setUint32(40, n * 2, true)
  const i16 = new Int16Array(ab, 44, n)
  for (let i = 0; i < n; i++) i16[i] = buf[i] * k
  return new Blob([ab], { type: 'audio/wav' })
}
