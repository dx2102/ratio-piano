import { parse } from 'acorn'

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

export function runUserCode(code) {
  parseCheck(code)
  const tail = '\n;return {' +
    'song: typeof song == "undefined" ? undefined : song,' +
    'base_freq: typeof base_freq == "undefined" ? undefined : base_freq,' +
    'beat_duration: typeof beat_duration == "undefined" ? undefined : beat_duration,' +
    'wavetables: typeof wavetables == "undefined" ? undefined : wavetables,' +
    'edo: typeof edo == "undefined" ? undefined : edo}'
  const fn = new Function('buildWavetable', code + tail)
  return fn(buildWavetable)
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

function planNotes(song, baseFreq, beat, edo) {
  const notes = []
  let maxEnd = 0
  for (let p = 0; p < song.length; p++) {
    const part = song[p]
    if (!Array.isArray(part)) throw new Error('song 的第 ' + (p + 1) + ' 个声部不是数组')
    let now = 0
    let duration = beat
    for (let i = 0; i < part.length; i++) {
      let item = part[i]
      if (Array.isArray(item) && item.length === 1) {
        duration = item[0] * beat
        continue
      }
      if (item !== null && typeof item === 'object' && !Array.isArray(item)) continue
      if (typeof item === 'number') item = [item]
      if (!Array.isArray(item)) throw new Error('第 ' + (p + 1) + ' 声部第 ' + (i + 1) + ' 项不是数字或数组')
      for (const ratio of item) {
        if (typeof ratio !== 'number' || !isFinite(ratio)) {
          throw new Error('第 ' + (p + 1) + ' 声部第 ' + (i + 1) + ' 项包含非数字')
        }
        if (ratio === 0) continue
        if (ratio < 0) throw new Error('第 ' + (p + 1) + ' 声部第 ' + (i + 1) + ' 项是负数')
        const noteDur = duration + 2 * beat
        const freq = baseFreq * approx(ratio, edo)
        if (freq > 220 * 16) {
          throw new Error('第 ' + (p + 1) + ' 声部第 ' + (i + 1) + ' 项：频率 ' + freq.toFixed(1) + ' Hz 超过上限 3520 Hz')
        }
        const nSamp = Math.floor(SR * noteDur)
        const bpos = now / beat
        let accent = 1
        if (distMultiple(bpos, 8) <= 0.01) accent = 1.5
        else if (distMultiple(bpos, 4) <= 0.01) accent = 1.25
        const start = Math.floor(SR * now)
        notes.push({ part: p, freq, nSamp, accent, start })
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

function getEnv(cache, n) {
  let e = cache.get(n)
  if (e) return e
  e = new Float64Array(n)
  for (let i = 0; i < n; i++) e[i] = Math.pow(0.02, i * 4 / DECAY_BASE)
  const a = Math.min(50, n)
  for (let i = 0; i < a; i++) e[i] *= i / 49
  const r = Math.min(1000, n)
  for (let i = 0; i < r; i++) e[n - r + i] *= 1 - (i + 1000 - r) / 999
  cache.set(n, e)
  return e
}

// 扁平乐谱：song = [ratio, ratio, ...]（不分声部），固定音符时长，
// 结尾渐弱靠与末尾的距离衰减，而不是 [n] 时长标记
function renderFlatWavetable(vars) {
  const baseFreq = vars.base_freq ?? 220 * Math.pow(2, 3 / 12)
  const beat = vars.beat_duration ?? 0.144
  const edo = vars.edo ?? null
  const song = vars.song
  let wts = vars.wavetables
  if (!wts || !wts.length) wts = [defaultWavetable()]
  const wt = padWt(wts[0])
  const L = wt.length - 1

  const noteDur = 6 * beat
  const nSamp = Math.floor(SR * noteDur)
  const total = Math.floor(SR * beat * (song.length + 9))
  const audio = new Float64Array(total)
  let noteCount = 0

  for (let i = 0; i < song.length; i++) {
    let ratio = song[i]
    if (typeof ratio !== 'number' || !isFinite(ratio)) {
      throw new Error('第 ' + (i + 1) + ' 项不是数字')
    }
    ratio = approx(ratio, edo)
    if (ratio === 0) continue
    const freq = baseFreq * ratio
    if (freq > 261 * 80) {
      throw new Error('第 ' + (i + 1) + ' 项：频率 ' + freq.toFixed(1) + ' Hz 超过上限')
    }
    noteCount++

    const wave = new Float64Array(nSamp)
    const inc = L * freq / SR
    let ph = 0
    for (let s = 0; s < nSamp; s++) {
      const i0 = ph | 0
      const a = wt[i0]
      wave[s] = a + (ph - i0) * (wt[i0 + 1] - a)
      ph += inc
      if (ph >= L) ph -= L
    }

    const attack = Math.max(1, Math.min(nSamp, Math.round(SR / freq * 0.5)))
    for (let s = 0; s < attack; s++) wave[s] *= s / Math.max(1, attack - 1)
    const decayLen = Math.min(nSamp, Math.round(4 * beat * SR))
    for (let s = 0; s < decayLen; s++) {
      wave[nSamp - decayLen + s] *= 1 - s / Math.max(1, decayLen - 1)
    }
    const decayStep = Math.pow(0.16, 1 / SR)
    let g = 1
    for (let s = 0; s < nSamp; s++) { wave[s] *= g; g *= decayStep }

    const dist = (song.length - i) / 16
    if (dist <= 1) {
      const g = (dist + 0.7) / 2
      for (let s = 0; s < nSamp; s++) wave[s] *= g
    }

    const start = Math.floor(i * SR * beat)
    const end = Math.min(total, start + nSamp)
    for (let s = 0; s < end - start; s++) audio[start + s] += wave[s]
  }

  return { audio, noteCount, seconds: audio.length / SR }
}

export function renderScore(vars) {
  const baseFreq = vars.base_freq ?? 220 * Math.pow(2, 3 / 12)
  const beat = vars.beat_duration ?? 0.144
  const edo = vars.edo ?? null
  if (!Array.isArray(vars.song) || vars.song.length === 0) {
    throw new Error('需要定义 song = [[...], ...]（每个内层数组是一个声部）')
  }
  if (typeof vars.song[0] === 'number') {
    return renderFlatWavetable(vars)
  }
  let wts = vars.wavetables
  if (!wts || !wts.length) wts = [defaultWavetable()]
  wts = wts.map(padWt)

  const plan = planNotes(vars.song, baseFreq, beat, edo)
  const audio = new Float64Array(plan.total)
  const envCache = new Map()

  for (const nt of plan.notes) {
    const wt = wts[nt.part % wts.length]
    const L = wt.length - 1
    const env = getEnv(envCache, nt.nSamp)
    const inc = L * nt.freq / SR
    const start = nt.start
    const acc = nt.accent
    const n = nt.nSamp
    let ph = 0
    for (let i = 0; i < n; i++) {
      const i0 = ph | 0
      const a = wt[i0]
      audio[start + i] += (a + (ph - i0) * (wt[i0 + 1] - a)) * env[i] * acc
      ph += inc
      if (ph >= L) ph -= L
    }
  }

  const head = Math.min(10000, audio.length)
  for (let i = 0; i < head; i++) audio[i] *= 1.01 - 0.01 * i / 9999
  const tail2 = Math.min(40000, audio.length)
  for (let i = 0; i < tail2; i++) {
    audio[audio.length - tail2 + i] *= 1 - (i + 40000 - tail2) / 39999
  }

  return { audio, noteCount: plan.notes.length, seconds: audio.length / SR }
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
