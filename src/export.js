import { Mp3Encoder } from '@breezystack/lamejs'
import { SR } from './engine.js'

function normalize16(f64) {
  let peak = 0
  for (let i = 0; i < f64.length; i++) {
    const a = f64[i] < 0 ? -f64[i] : f64[i]
    if (a > peak) peak = a
  }
  const k = peak > 0 ? 32767 / peak : 0
  const pcm = new Int16Array(f64.length)
  for (let i = 0; i < f64.length; i++) pcm[i] = Math.round(f64[i] * k)
  return pcm
}

export function encodeWav(f64) {
  const pcm = normalize16(f64)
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

export async function encodeMp3(f64) {
  const pcm = normalize16(f64)
  const enc = new Mp3Encoder(1, SR, 192)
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

const CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15]
const PPQ = 480

function vlq(n) {
  const out = [n & 0x7f]
  while (n >>= 7) out.unshift((n & 0x7f) | 0x80)
  return out
}

export function encodeMidi(notes, beat) {
  const events = []
  const chans = CHANNELS.map((ch) => ({ ch, bend: -1, ends: [] }))
  const lastOff = new Map()
  const sorted = [...notes].sort((a, b) => a.start - b.start)
  for (const nt of sorted) {
    const tick = Math.round(nt.start / SR / beat * PPQ)
    const endTick = Math.max(tick + 1, Math.round((nt.start + nt.nSamp) / SR / beat * PPQ))
    const m = 69 + 12 * Math.log2(nt.freq / 440)
    const pitch = Math.max(0, Math.min(127, Math.round(m)))
    const bend = Math.max(0, Math.min(16383, Math.round(8192 + (m - pitch) * 4096)))
    for (const c of chans) c.ends = c.ends.filter((e) => e > tick)
    let c = chans.find((c) => c.bend === bend)
    if (!c) c = chans.find((c) => c.bend === -1) || chans.find((c) => c.ends.length === 0)
    if (!c) c = chans.reduce((a, b) => Math.max(...a.ends) <= Math.max(...b.ends) ? a : b)
    if (c.bend !== bend) {
      c.bend = bend
      events.push({ tick, pri: 2, data: [0xe0 | c.ch, bend & 0x7f, bend >> 7] })
    }
    c.ends.push(endTick)
    const vel = Math.max(1, Math.min(127, Math.round(90 * nt.gain)))
    const key = c.ch * 128 + pitch
    const prev = lastOff.get(key)
    if (prev && prev.tick > tick) prev.tick = tick
    const off = { tick: endTick, pri: 1, data: [0x80 | c.ch, pitch, 0] }
    lastOff.set(key, off)
    events.push({ tick, pri: 3, data: [0x90 | c.ch, pitch, vel] })
    events.push(off)
  }
  const tempo = Math.min(0xffffff, Math.round(beat * 1e6))
  events.push({ tick: 0, pri: 0, data: [0xff, 0x51, 0x03, tempo >> 16, (tempo >> 8) & 0xff, tempo & 0xff] })
  for (const c of chans) {
    if (c.bend === -1) continue
    events.push({ tick: 0, pri: 0, data: [0xc0 | c.ch, 0] })
    events.push({ tick: 0, pri: 0, data: [0xb0 | c.ch, 0x65, 0] })
    events.push({ tick: 0, pri: 0, data: [0xb0 | c.ch, 0x64, 0] })
    events.push({ tick: 0, pri: 0, data: [0xb0 | c.ch, 0x06, 2] })
    events.push({ tick: 0, pri: 0, data: [0xb0 | c.ch, 0x26, 0] })
  }
  events.sort((a, b) => a.tick - b.tick || a.pri - b.pri)
  const track = []
  let last = 0
  for (const e of events) {
    track.push(...vlq(e.tick - last), ...e.data)
    last = e.tick
  }
  track.push(0, 0xff, 0x2f, 0)
  const n = track.length
  const bytes = new Uint8Array(22 + n)
  bytes.set([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, PPQ >> 8, PPQ & 0xff], 0)
  bytes.set([0x4d, 0x54, 0x72, 0x6b, n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff], 14)
  bytes.set(track, 22)
  return new Blob([bytes], { type: 'audio/midi' })
}
