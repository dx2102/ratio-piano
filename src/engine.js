import { parse } from 'acorn'
import { t } from './i18n.js'

// 48000 Hz, the usual sound card rate: the AudioContext is created at this rate too, so the browser never resamples on playback
// (Firefox resampled the old 44100 Hz buffers audibly, which added a metallic noise to pure sine waves)
export const SR = 48000
const WT_LEN = 2000

// Plain Fourier sum: wavetable[i] = sum over h of partials[h] * sin(2*pi*h*i / N), with no hidden scaling.
// The table holds N points of one period without the endpoint (phase 2*pi). padWt appends point 0 at the end, so playback wraps into the next period.
// This used to divide by N - 1 (from np.linspace in the original Python, which includes the endpoint), so the last point and the appended point were both phase 0.
// Each period then paused briefly at its end, adding high harmonics around -60 dB that may sound grainy in low passages. The pitch was always correct.
// Scores that want the harmonics to fall off (for example 1/h^0.1) multiply that into their partials themselves.
export function buildWavetable(partials) {
  const w = new Float64Array(WT_LEN)
  for (const k in partials) {
    const h = +k
    const a = partials[k]
    for (let i = 0; i < WT_LEN; i++) {
      w[i] += a * Math.sin(2 * Math.PI * h * i / WT_LEN)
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

// Switching tuning inside a part: { edo: 12 } rounds the following notes to 12-TET, { edo: null } switches back to just intonation. Affects only its own part
const isTuningMark = (it) => it !== null && typeof it === 'object' && !Array.isArray(it) && 'edo' in it

// Remove all tuning marks so the whole piece uses one tuning (edo null means just intonation). Used for comparison versions on the practice page and in batch export
export function forceTuning(vars, edo) {
  return { ...vars, edo, song: vars.song.map((part) => part.filter((it) => !isTuningMark(it))) }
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
  const names = ['song', 'base_freq', 'beat_duration', 'beats_per_bar', 'bar_offset', 'wavetables', 'edo',
    'attack_beats', 'decay_beats', 'decay_per_second', 'release_beats', 'accent', 'final_fade_notes']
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

// An error in one item of the score. It carries the part and item index, so the UI can map it to a line with songLocations and mark that item in the editor
function itemError(message, part, item) {
  const e = new Error(message)
  e.part = part
  e.item = item
  return e
}

function planNotes(song, opt) {
  const { baseFreq, beat, tailSamp, accentOn, finalFadeNotes } = opt
  const notes = []
  const rests = []
  let maxEnd = 0
  for (let p = 0; p < song.length; p++) {
    const part = song[p]
    if (!Array.isArray(part)) throw new Error(t('part {n} of song is not an array', { n: p + 1 }))
    let now = 0
    let duration = beat
    let edo = opt.edo
    for (let i = 0; i < part.length; i++) {
      let item = part[i]
      const where = t('part {p}, item {i}', { p: p + 1, i: i + 1 })
      const fail = (msg) => itemError(where + msg, p, i)
      if (Array.isArray(item) && item.length === 1) {
        if (typeof item[0] !== 'number' || !isFinite(item[0])) {
          throw fail(t(': its duration marker is {v}, check for a missing comma nearby', { v: String(item[0]) }))
        }
        duration = item[0] * beat
        continue
      }
      if (isTuningMark(item)) {
        edo = item.edo
        continue
      }
      if (item !== null && typeof item === 'object' && !Array.isArray(item)) continue
      if (item === undefined || (typeof item === 'number' && !isFinite(item))) {
        throw fail(t(' is {v}, check for a missing comma nearby', { v: String(item) }))
      }
      if (typeof item === 'number') item = [item]
      if (!Array.isArray(item)) throw fail(t(' is not a number or an array'))
      for (let k = 0; k < item.length; k++) {
        const ratio = item[k]
        if (typeof ratio !== 'number' || !isFinite(ratio)) {
          throw fail(t(' contains {v}, check for a missing comma nearby', { v: String(ratio) }))
        }
        if (ratio === 0) {
          rests.push({ part: p, item: i, dur: duration, start: Math.floor(SR * now) })
          continue
        }
        if (ratio < 0) throw fail(t(' is negative'))
        const freq = baseFreq * approx(ratio, edo)
        if (freq > 220 * 16) {
          throw fail(t(': frequency {f} Hz exceeds the 3520 Hz limit', { f: freq.toFixed(1) }))
        }
        const nSamp = Math.floor(SR * duration) + tailSamp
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
        notes.push({ part: p, item: i, k, ratio, dur: duration, freq, nSamp, gain, start, edo })
        if (start + nSamp > maxEnd) maxEnd = start + nSamp
      }
      now += duration
    }
  }
  return { notes, rests, total: maxEnd + Math.floor(SR * 0.5) }
}

function padWt(src) {
  const L = src.length
  const w = new Float64Array(L + 1)
  for (let i = 0; i < L; i++) w[i] = src[i]
  w[L] = src[0]
  return w
}

function getEnv(cache, n, attack, release, decayPerSec) {
  let e = cache.get(n)
  if (e) return e
  e = new Float64Array(n)
  const step = Math.pow(decayPerSec, 1 / SR)
  let g = 1
  for (let i = 0; i < n; i++) { e[i] = g; g *= step }
  const a = Math.min(attack, n)
  for (let i = 0; i < a; i++) e[i] *= i / Math.max(1, a - 1)
  const r = Math.min(release, n)
  for (let i = 0; i < r; i++) e[n - r + i] *= 1 - i / Math.max(1, r - 1)
  cache.set(n, e)
  return e
}

function scoreOptions(vars) {
  if (!Array.isArray(vars.song) || vars.song.length === 0 || !Array.isArray(vars.song[0])) {
    throw new Error(t('Define song = [[...], ...] (each inner array is one part)'))
  }
  const beat = vars.beat_duration ?? 0.144
  const decayBeats = vars.decay_beats ?? 2
  const release = vars.release_beats != null ? Math.max(1, Math.round(vars.release_beats * beat * SR)) : Math.round(SR * 1000 / 44100) // default release: 22.7 ms (1000 samples at the old 44100 Hz)
  return {
    beat,
    decayBeats,
    release,
    decayPerSec: vars.decay_per_second ?? 0.02,
    attack: vars.attack_beats != null ? Math.max(1, Math.round(vars.attack_beats * beat * SR)) : Math.round(SR * 50 / 44100), // default attack: 1.1 ms
    plan: {
      baseFreq: vars.base_freq ?? 220 * Math.pow(2, 3 / 12),
      beat,
      edo: vars.edo ?? null,
      tailSamp: Math.round(decayBeats * beat * SR) + release,
      accentOn: vars.accent ?? false,
      finalFadeNotes: vars.final_fade_notes ?? 0,
    },
  }
}

// Plan the notes without synthesizing audio. Each note has part / item / k (index within a chord) / ratio / start (in samples) / dur (seconds) /
// edo (the equal temperament it is rounded to, null for just intonation)
export function planScore(vars) {
  return planNotes(vars.song, scoreOptions(vars).plan).notes
}

// With clip = [t0, t1] (seconds), render only the notes in that span and shift t0 to the start. Used for practice page excerpts.
// Notes that start before t0 and are still within their written duration are included: they continue from t0 without a new attack (same rule as notesIn in quiz.js)
export async function renderScore(vars, clip = null) {
  const { beat, decayBeats, release, decayPerSec, attack, plan: opt } = scoreOptions(vars)

  let wts = vars.wavetables
  if (!wts || !wts.length) wts = [defaultWavetable()]
  wts = wts.map(padWt)

  const plan = planNotes(vars.song, opt)
  if (clip) {
    const s0 = Math.floor(clip[0] * SR)
    const s1 = Math.floor(clip[1] * SR)
    const tol = SR * 1e-3 // 1 ms, the same as EPS in quiz.js: a note that ends exactly on the bar line does not count as carried in
    plan.notes = plan.notes.filter((n) => n.start < s1 - tol && n.start + n.dur * SR > s0 + tol)
      .map((n) => ({ ...n, start: n.start - s0 }))
    plan.rests = []
    // Pieces with long ringing (such as Wet Hands) have long tails. An excerpt is at most 1.5 s longer than the clip and fades out at the end
    let end = 0
    for (const n of plan.notes) end = Math.max(end, n.start + n.nSamp)
    plan.total = Math.min(end + Math.floor(SR * 0.5), s1 - s0 + Math.floor(SR * 1.5))
  }
  const audio = new Float64Array(plan.total)
  const envCache = new Map()

  const mc = new MessageChannel()
  const tick = () => new Promise((r) => { mc.port1.onmessage = r; mc.port2.postMessage(0) })
  try {
    let done = 0
    for (const nt of plan.notes) {
      const wt = wts[nt.part % wts.length]
      const L = wt.length - 1
      const env = getEnv(envCache, nt.nSamp, attack, release, decayPerSec)
      const inc = L * nt.freq / SR
      const start = nt.start
      const acc = nt.gain
      const n = Math.min(nt.nSamp, audio.length - start)
      // Notes that started before the excerpt (negative start): skip the part before it, so phase and envelope pick up from the start of the excerpt
      const skip = Math.max(0, -start)
      let ph = (inc * skip) % L
      for (let i = skip; i < n; i++) {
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

  const fadeLen = Math.round(SR * 40000 / 44100) // final fade: 0.91 s
  const tail2 = Math.min(fadeLen, audio.length)
  for (let i = 0; i < tail2; i++) {
    audio[audio.length - tail2 + i] *= 1 - (i + fadeLen - tail2) / (fadeLen - 1)
  }

  return {
    audio,
    notes: plan.notes,
    rests: plan.rests,
    noteCount: plan.notes.length,
    seconds: audio.length / SR,
    beat,
    env: { attackSec: attack / SR, decayBeats, decayPerSec, releaseSec: release / SR, beat },
  }
}
