import { Mp3Encoder } from '@breezystack/lamejs'
import { SR } from './engine.js'

// peak is optional: pass the same value for several files (A/B comparisons) so they keep their relative loudness.
// Without it, each file is scaled to its own peak
function normalize16(f64, peak = 0) {
  if (!peak) {
    for (let i = 0; i < f64.length; i++) {
      const a = f64[i] < 0 ? -f64[i] : f64[i]
      if (a > peak) peak = a
    }
  }
  const k = peak > 0 ? 32767 / peak : 0
  const pcm = new Int16Array(f64.length)
  for (let i = 0; i < f64.length; i++) pcm[i] = Math.round(f64[i] * k)
  return pcm
}

export function encodeWav(f64, peak) {
  const pcm = normalize16(f64, peak)
  const n = pcm.length
  const buf = new ArrayBuffer(44)
  const dv = new DataView(buf)
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF')
  dv.setUint32(4, 36 + n * 2, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  dv.setUint32(16, 16, true)
  dv.setUint16(20, 1, true)
  dv.setUint16(22, 1, true)
  dv.setUint32(24, SR, true)
  dv.setUint32(28, SR * 2, true)
  dv.setUint16(32, 2, true)
  dv.setUint16(34, 16, true)
  str(36, 'data')
  dv.setUint32(40, n * 2, true)
  return new Blob([buf, pcm], { type: 'audio/wav' })
}

export async function encodeMp3(f64, peak) {
  const pcm = normalize16(f64, peak)
  const enc = new Mp3Encoder(1, SR, 320)
  const parts = []
  const mc = new MessageChannel()
  const tick = () => new Promise((r) => { mc.port1.onmessage = r; mc.port2.postMessage(0) })
  try {
    const CHUNK = 1152 * 32
    for (let i = 0; i < pcm.length; i += CHUNK) {
      const d = enc.encodeBuffer(pcm.subarray(i, Math.min(pcm.length, i + CHUNK)))
      if (d.length) parts.push(d)
      await tick()
    }
  } finally {
    mc.port1.close()
    mc.port2.close()
  }
  const end = enc.flush()
  if (end.length) parts.push(end)
  return new Blob(parts, { type: 'audio/mpeg' })
}

const GM_CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15]
const MPE_CHANNELS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15]
const PPQ = 480

function vlq(n) {
  const out = [n & 0x7f]
  while (n >>= 7) out.unshift((n & 0x7f) | 0x80)
  return out
}

export function encodeMidi(notes, beat, mode = 'bend') {
  const events = []
  const push = (tick, pri, data) => {
    const e = { tick, pri, data }
    events.push(e)
    return e
  }
  const lastOff = new Map()
  const noteOnOff = (tick, endTick, ch, pitch, vel) => {
    const key = ch * 128 + pitch
    const prev = lastOff.get(key)
    if (prev && prev.tick > tick) prev.tick = tick
    push(tick, 3, [0x90 | ch, pitch, vel])
    lastOff.set(key, push(endTick, 1, [0x80 | ch, pitch, 0]))
  }
  const chans = (mode === 'mpe' ? MPE_CHANNELS : GM_CHANNELS).map((ch) => ({ ch, bend: -1, ends: [] }))
  const keys = new Map()
  const sorted = [...notes].sort((a, b) => a.start - b.start)
  for (const nt of sorted) {
    const tick = Math.round(nt.start / SR / beat * PPQ)
    const endTick = Math.max(tick + 1, Math.round((nt.start + nt.nSamp) / SR / beat * PPQ))
    const m = 69 + 12 * Math.log2(nt.freq / 440)
    const vel = Math.max(1, Math.min(127, Math.round(90 * nt.gain)))
    if (mode === '12edo') {
      noteOnOff(tick, endTick, 0, Math.max(0, Math.min(127, Math.round(m))), vel)
      continue
    }
    if (mode === 'mts') {
      const xx = Math.max(0, Math.min(126, Math.floor(m)))
      const fr = Math.max(0, Math.min(16383, Math.round((m - xx) * 16384)))
      const tuning = xx * 16384 + fr
      let pick = null
      for (let d = 0; d < 128 && !pick; d++) {
        for (const s of d === 0 ? [0] : [d, -d]) {
          const k = Math.round(m) + s
          if (k < 0 || k > 127) continue
          if (!keys.has(k)) keys.set(k, { tuning: -1, ends: [] })
          const st = keys.get(k)
          st.ends = st.ends.filter((e) => e > tick)
          if (st.tuning === tuning || st.ends.length === 0) {
            pick = [k, st]
            break
          }
        }
      }
      if (!pick) {
        const k0 = Math.max(0, Math.min(127, Math.round(m)))
        if (!keys.has(k0)) keys.set(k0, { tuning: -1, ends: [] })
        pick = [k0, keys.get(k0)]
      }
      const [k, st] = pick
      if (st.tuning !== tuning) {
        st.tuning = tuning
        push(tick, 2, [0xf0, 11, 0x7f, 0x7f, 0x08, 0x02, 0, 1, k, xx, fr >> 7, fr & 0x7f, 0xf7])
      }
      st.ends.push(endTick)
      noteOnOff(tick, endTick, 0, k, vel)
      continue
    }
    const pitch = Math.max(0, Math.min(127, Math.round(m)))
    const bend = Math.max(0, Math.min(16383, Math.round(8192 + (m - pitch) * 4096)))
    for (const c of chans) c.ends = c.ends.filter((e) => e > tick)
    let c = chans.find((c) => c.bend === bend)
    if (!c) c = chans.find((c) => c.bend === -1) || chans.find((c) => c.ends.length === 0)
    if (!c) c = chans.reduce((a, b) => Math.max(...a.ends) <= Math.max(...b.ends) ? a : b)
    if (c.bend !== bend) {
      c.bend = bend
      push(tick, 2, [0xe0 | c.ch, bend & 0x7f, bend >> 7])
    }
    c.ends.push(endTick)
    noteOnOff(tick, endTick, c.ch, pitch, vel)
  }
  const tempo = Math.min(0xffffff, Math.round(beat * 1e6))
  push(0, 0, [0xff, 0x51, 0x03, tempo >> 16, (tempo >> 8) & 0xff, tempo & 0xff])
  if (mode === 'mts' || mode === '12edo') {
    push(0, 0, [0xc0, 0])
  } else {
    if (mode === 'mpe') {
      push(0, 0, [0xb0, 0x65, 0])
      push(0, 0, [0xb0, 0x64, 0x06])
      push(0, 0, [0xb0, 0x06, 15])
    }
    for (const c of chans) {
      if (c.bend === -1) continue
      push(0, 0, [0xc0 | c.ch, 0])
      push(0, 0, [0xb0 | c.ch, 0x65, 0])
      push(0, 0, [0xb0 | c.ch, 0x64, 0])
      push(0, 0, [0xb0 | c.ch, 0x06, 2])
      push(0, 0, [0xb0 | c.ch, 0x26, 0])
    }
  }
  events.sort((a, b) => a.tick - b.tick || a.pri - b.pri)
  const groups = new Map([[-1, []]])
  for (const e of events) {
    const s = e.data[0]
    const key = s === 0xff ? -1 : s === 0xf0 ? 0 : s & 0x0f
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(e)
  }
  const chunks = []
  for (const key of [...groups.keys()].sort((a, b) => a - b)) {
    const track = []
    let last = 0
    for (const e of groups.get(key)) {
      track.push(...vlq(e.tick - last), ...e.data)
      last = e.tick
    }
    track.push(0, 0xff, 0x2f, 0)
    chunks.push(track)
  }
  const total = chunks.reduce((s, tr) => s + 8 + tr.length, 0)
  const bytes = new Uint8Array(14 + total)
  bytes.set([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, chunks.length >> 8, chunks.length & 0xff, PPQ >> 8, PPQ & 0xff], 0)
  let o = 14
  for (const tr of chunks) {
    const n = tr.length
    bytes.set([0x4d, 0x54, 0x72, 0x6b, n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff], o)
    bytes.set(tr, o + 8)
    o += 8 + n
  }
  return new Blob([bytes], { type: 'audio/midi' })
}
