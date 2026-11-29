import { parse } from 'acorn'
import { t } from './i18n.js'

export const SR = 44100
const WT_LEN = 2000

// 纯粹的傅里叶求和：wavetable[i] = Σ partials[h] * sin(2π h i / N)，不做任何隐藏缩放。
// 表里是一个周期的 N 个点，不含终点（相位 2π），播放时 padWt 在末尾补回第 0 个点，正好接上下一个周期。
// 以前除的是 N - 1（来自 Python 原版 np.linspace 默认含终点），最后一个点和补回的点都是相位 0，
// 每个周期末尾卡住一小段，多出约 -60 dB 的高次泛音，低音区的段落里可能听得出颗粒感。音高一直是准的。
// 谁的曲子需要谐波衰减（比如 1/h^0.1），自己在算 partials 字典时显式乘上去。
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

// 曲中切换律制：声部里写 { edo: 12 }，之后的音取整到 12 平均律；{ edo: null } 切回纯律。只管所在的声部
const isTuningMark = (it) => it !== null && typeof it === 'object' && !Array.isArray(it) && 'edo' in it

// 去掉所有切换标记，整首用同一种律制（edo 为 null 是纯律）。练习页和批量导出做对比版本时用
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

// 乐谱里某一项出错：错误上带着声部和项的编号，界面用 songLocations 换成行号，在编辑器里标出那一项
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
  const release = vars.release_beats != null ? Math.max(1, Math.round(vars.release_beats * beat * SR)) : 1000
  return {
    beat,
    decayBeats,
    release,
    decayPerSec: vars.decay_per_second ?? 0.02,
    attack: vars.attack_beats != null ? Math.max(1, Math.round(vars.attack_beats * beat * SR)) : 50,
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

// 只排出音符表、不合成音频。每个音符带 part / item / k（和弦里第几个）/ ratio / start（采样点）/ dur（秒）/
// edo（这个音按几平均律取整，null 是纯律）
export function planScore(vars) {
  return planNotes(vars.song, scoreOptions(vars).plan).notes
}

// clip = [t0, t1]（秒）时只渲染这段时间里的音符，并把 t0 平移到开头，练习页截取片段用。
// 开始得比 t0 早、乐谱时值还没结束的音也放：从 t0 那一刻接着响，不重新起音（和 quiz.js 的 notesIn 一致）
export async function renderScore(vars, clip = null) {
  const { beat, decayBeats, release, decayPerSec, attack, plan: opt } = scoreOptions(vars)

  let wts = vars.wavetables
  if (!wts || !wts.length) wts = [defaultWavetable()]
  wts = wts.map(padWt)

  const plan = planNotes(vars.song, opt)
  if (clip) {
    const s0 = Math.floor(clip[0] * SR)
    const s1 = Math.floor(clip[1] * SR)
    const tol = SR * 1e-3 // 和 quiz.js 的 EPS 一样是 1 毫秒：刚好在小节线上结束的音不算跨进来
    plan.notes = plan.notes.filter((n) => n.start < s1 - tol && n.start + n.dur * SR > s0 + tol)
      .map((n) => ({ ...n, start: n.start - s0 }))
    plan.rests = []
    // 长余音的曲子（比如 Wet Hands）尾巴很长，片段最多比 clip 多 1.5 秒，靠末尾淡出收掉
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
      // 片段开头之前就开始的音（start 是负数）：跳过前面那段，相位和包络都从片段开头那一刻接上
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

  const tail2 = Math.min(40000, audio.length)
  for (let i = 0; i < tail2; i++) {
    audio[audio.length - tail2 + i] *= 1 - (i + 40000 - tail2) / 39999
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
