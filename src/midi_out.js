// Real-time MIDI output through the Web MIDI API. It follows the audio player: events are sent a little ahead of the playhead.
// Tuning uses pitch bend, as in the "MIDI (pitch bend)" export: notes with different detuning go to different channels,
// each with its own bend (range 2 semitones). Channel 10 (drums) is skipped.
import { SR } from './engine.js'

const CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15]
const AHEAD = 0.15 // seconds sent ahead of the playhead

let access = null
let out = null
let events = []
let cursor = 0
let lastPos = 0
let running = false
const sounding = new Map() // channel * 128 + pitch -> number of note-ons sent without a note-off

export function midiSupported() {
  return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function'
}

// Asks the browser for MIDI access (it may show a permission prompt) and returns the names of the output ports
export async function midiOutputs(onChange) {
  if (!access) {
    access = await navigator.requestMIDIAccess()
    if (onChange) access.onstatechange = onChange
  }
  return [...access.outputs.values()].map((p) => p.name)
}

export function setMidiOutput(name) {
  silence()
  running = false
  out = (name && access && [...access.outputs.values()].find((p) => p.name === name)) || null
  return out != null
}

// Turn the notes of a render into a time-sorted list of MIDI messages: { t (seconds), pri, data }
export function planMidi(notes) {
  const evs = []
  const chans = CHANNELS.map((ch) => ({ ch, bend: -1, ends: [] }))
  const lastOff = new Map()
  for (const nt of [...notes].sort((a, b) => a.start - b.start)) {
    const t = nt.start / SR
    const end = (nt.start + nt.nSamp) / SR
    const m = 69 + 12 * Math.log2(nt.freq / 440)
    const pitch = Math.max(0, Math.min(127, Math.round(m)))
    const bend = Math.max(0, Math.min(16383, Math.round(8192 + (m - pitch) * 4096)))
    const vel = Math.max(1, Math.min(127, Math.round(90 * nt.gain)))
    for (const c of chans) c.ends = c.ends.filter((e) => e > t)
    let c = chans.find((c) => c.bend === bend)
    if (!c) c = chans.find((c) => c.bend === -1) || chans.find((c) => c.ends.length === 0)
    if (!c) c = chans.reduce((a, b) => Math.max(...a.ends) <= Math.max(...b.ends) ? a : b)
    if (c.bend !== bend) {
      c.bend = bend
      evs.push({ t, pri: 2, data: [0xe0 | c.ch, bend & 0x7f, bend >> 7] })
    }
    c.ends.push(end)
    // The same key again on the same channel: end the earlier note where the new one starts.
    // If both start together (two parts in unison), send it once and keep the longer one
    const key = c.ch * 128 + pitch
    const prev = lastOff.get(key)
    if (prev && prev.on === t) {
      prev.t = Math.max(prev.t, end)
      continue
    }
    if (prev && prev.t > t) prev.t = t
    evs.push({ t, pri: 3, data: [0x90 | c.ch, pitch, vel] })
    const off = { t: end, pri: 1, on: t, data: [0x80 | c.ch, pitch, 0] }
    evs.push(off)
    lastOff.set(key, off)
  }
  return evs.sort((a, b) => a.t - b.t || a.pri - b.pri)
}

export function setMidiNotes(notes) {
  silence()
  running = false
  events = planMidi(notes)
}

function send(data, at) {
  const kind = data[0] & 0xf0
  if (kind === 0x90 || kind === 0x80) {
    const key = (data[0] & 0x0f) * 128 + data[1]
    const n = (sounding.get(key) || 0) + (kind === 0x90 ? 1 : -1)
    if (n > 0) sounding.set(key, n)
    else sounding.delete(key)
  }
  out.send(data, at)
}

// Stop everything that is sounding. Messages already handed to the browser cannot be taken back,
// so the note-offs are timed just after the last of them
function silence() {
  if (!out) return
  const at = performance.now() + AHEAD * 1000 + 20
  for (const key of sounding.keys()) out.send([0x80 | (key >> 7), key & 127, 0], at)
  sounding.clear()
  for (const ch of CHANNELS) out.send([0xb0 | ch, 123, 0], at)
}

// Call this often (every 25 ms or so) with the player position in seconds
export function midiTick(pos, playing) {
  if (!out) return
  if (!playing) {
    if (running) silence()
    running = false
    return
  }
  if (!running || pos < lastPos - 0.05 || pos > lastPos + 0.5) {
    // Start, seek or loop: start again from pos, with each channel set to the bend it has at that point
    silence()
    running = true
    cursor = events.findIndex((e) => e.t >= pos)
    if (cursor < 0) cursor = events.length
    const now = performance.now()
    const bends = new Map()
    for (let i = 0; i < cursor; i++) if ((events[i].data[0] & 0xf0) === 0xe0) bends.set(events[i].data[0], events[i].data)
    for (const ch of CHANNELS) {
      for (const cc of [[0x65, 0], [0x64, 0], [0x06, 2], [0x26, 0]]) out.send([0xb0 | ch, ...cc], now)
    }
    for (const data of bends.values()) out.send(data, now)
  }
  lastPos = pos
  const now = performance.now()
  while (cursor < events.length && events[cursor].t < pos + AHEAD) {
    const e = events[cursor++]
    send(e.data, now + Math.max(0, e.t - pos) * 1000)
  }
}
