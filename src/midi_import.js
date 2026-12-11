// Import a standard MIDI file as a score. The file is assumed to be in 12-TET, so every note is written as 2**(k/12),
// k keys above middle C, to be replaced by ratios by hand.
// Limits: only the first tempo and time signature are used; drums (channel 10), velocity and pitch bend are dropped;
// each track and channel becomes one part, so a note held over later notes of the same part is cut short and left to ring.

export function parseMidi(b) {
  const str = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])
  const u32 = (o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0
  if (b.length < 14 || str(0) !== 'MThd') throw new Error('not a MIDI file')
  const division = (b[12] << 8) | b[13]
  if (division & 0x8000) throw new Error('SMPTE time division is not supported')
  const out = { ppq: division, tempos: [], timeSig: null, names: [], notes: [] }
  let o = 8 + u32(4)
  for (let track = 0; o + 8 <= b.length; ) {
    const type = str(o)
    const end = Math.min(b.length, o + 8 + u32(o + 4))
    o += 8
    if (type !== 'MTrk') { o = end; continue }
    const vlq = () => {
      let v = 0
      while (o < end) {
        const c = b[o++]
        v = v * 128 + (c & 0x7f)
        if (!(c & 0x80)) break
      }
      return v
    }
    const open = new Map()
    let tick = 0
    let status = 0
    while (o < end) {
      tick += vlq()
      if (b[o] & 0x80) status = b[o++]
      if (status === 0xff) {
        const meta = b[o++]
        const len = vlq()
        if (meta === 0x51 && len === 3) out.tempos.push({ tick, us: (b[o] << 16) | (b[o + 1] << 8) | b[o + 2] })
        if (meta === 0x58 && len >= 2 && !out.timeSig) out.timeSig = [b[o], 2 ** b[o + 1]]
        if (meta === 0x03 && out.names[track] == null) out.names[track] = new TextDecoder().decode(b.subarray(o, o + len))
        o += len
      } else if (status === 0xf0 || status === 0xf7) {
        o += vlq()
      } else {
        const kind = status & 0xf0
        const ch = status & 0x0f
        const d1 = b[o++]
        const d2 = kind === 0xc0 || kind === 0xd0 ? 0 : b[o++]
        const key = ch * 128 + d1
        if (kind === 0x90 && d2 > 0) {
          if (!open.has(key)) open.set(key, [])
          open.get(key).push(tick)
        } else if (kind === 0x80 || kind === 0x90) {
          const st = open.get(key)
          if (st && st.length) out.notes.push({ tick: st.shift(), end: tick, pitch: d1, ch, track })
        }
      }
    }
    // Notes that were never switched off end with the track
    for (const [key, st] of open) for (const t0 of st) out.notes.push({ tick: t0, end: tick, pitch: key % 128, ch: key >> 7, track })
    o = end
    track++
  }
  out.tempos.sort((a, c) => a.tick - c.tick)
  return out
}

const gcd = (a, c) => c ? gcd(c, a % c) : a
const frac = (n, d) => {
  const g = gcd(n, d)
  return d / g === 1 ? String(n / g) : n / g + '/' + d / g
}

function pitchText(k) {
  if (k % 12 === 0) return k >= 0 ? String(2 ** (k / 12)) : '1/' + 2 ** (-k / 12)
  return '2**(' + k + '/12)'
}

export function midiToScore(midi, fileName = '') {
  const all = midi.notes.filter((n) => n.ch !== 9)
  const notes = all.filter((n) => n.pitch <= 104) // the engine rejects frequencies above 3520 Hz
  if (!notes.length) throw new Error('no notes found')
  const ppq = midi.ppq

  // Grid: the coarsest division of a quarter note that every note start falls on.
  // If there is none (a played, unquantized file), the coarsest one that fits 98% of them, or 1/24
  const fits = (d) => notes.filter((n) => Math.abs(n.tick - Math.round(n.tick * d / ppq) * ppq / d) <= ppq / 50).length
  const divs = [1, 2, 3, 4, 6, 8, 12, 16, 24]
  const div = divs.find((d) => fits(d) === notes.length) || divs.find((d) => fits(d) >= notes.length * 0.98) || 24
  const unit = ppq / div
  const [num, den] = midi.timeSig || [4, 4]
  const bar = Math.max(1, Math.round(div * 4 * num / den))
  const first = Math.min(...notes.map((n) => Math.round(n.tick / unit)))
  const shift = Math.floor(first / bar) * bar // drop empty bars at the start, keep a pickup

  // One part per track and channel. Notes that start together form a chord. A part plays one item after another,
  // so a note lasts until the next note of its part starts. A held note is cut there, but it keeps ringing in its decay tail:
  // decay_beats is set to the longest such cut, so every note sounds at least as long as in the file
  const groups = new Map()
  for (const n of notes) {
    const key = n.track * 16 + n.ch
    if (!groups.has(key)) groups.set(key, { name: midi.names[n.track], chords: new Map() })
    const s = Math.round(n.tick / unit) - shift
    const e = Math.max(s + 1, Math.round(n.end / unit) - shift)
    const chords = groups.get(key).chords
    if (!chords.has(s)) chords.set(s, { s, e, keys: new Set() })
    const c = chords.get(s)
    c.e = Math.max(c.e, e)
    c.keys.add(n.pitch - 60)
  }
  const parts = []
  let cut = 0
  for (const g of groups.values()) {
    const items = [...g.chords.values()].sort((a, c) => a.s - c.s)
    items.forEach((c, i) => {
      if (i + 1 >= items.length || c.e <= items[i + 1].s) return
      cut = Math.max(cut, c.e - items[i + 1].s)
      c.e = items[i + 1].s
    })
    parts.push({ name: g.name, items })
  }

  const lines = []
  for (const v of parts) {
    // Tokens: [length in grid units, text]. Rests are split at bar lines, notes are not
    const toks = []
    let cur = 0
    const rest = (to) => {
      while (cur < to) {
        const stop = Math.min(to, (Math.floor(cur / bar) + 1) * bar)
        toks.push([stop - cur, '0', cur])
        cur = stop
      }
    }
    for (const c of v.items) {
      rest(c.s)
      const ks = [...c.keys].sort((a, c) => a - c).map(pitchText)
      toks.push([c.e - c.s, ks.length === 1 ? ks[0] : '[' + ks.join(', ') + ']', c.s])
      cur = c.e
    }
    const rows = []
    let row = null
    let rowBar = -1
    let dur = 0
    for (const [len, text, at] of toks) {
      const b = Math.floor(at / bar)
      if (b !== rowBar) {
        rows.push(row = [])
        rowBar = b
        dur = 0
      }
      if (len !== dur) {
        row.push('[' + frac(len, div) + ']')
        dur = len
      }
      row.push(text)
    }
    const head = v.name ? '  // ' + v.name.replace(/[\r\n]/g, ' ') + '\n' : ''
    lines.push(head + rows.map((r) => '  ' + r.join(', ') + ',').join('\n'))
  }

  const us = midi.tempos.length ? midi.tempos[0].us : 500000
  const notesLost = all.length - notes.length
  const head = ['// Imported from ' + (fileName || 'a MIDI file') + ' (12-TET). Every note is 2**(k/12), k keys above middle C. Replace them with ratios by hand.']
  if (midi.tempos.length > 1) head.push('// The file changes tempo ' + (midi.tempos.length - 1) + ' times. Only the first tempo is used.')
  if (notesLost) head.push('// ' + notesLost + ' notes above 3520 Hz were dropped.')
  return head.join('\n') + '\n\n' +
    'let base_freq = 220 * 2**(3/12)\n' +
    'let beat_duration = ' + +(us / 1e6).toFixed(4) + '\n' +
    'let beats_per_bar = ' + +(bar / div).toFixed(4) + '\n' +
    'let decay_beats = ' + Math.max(2, Math.min(16, Math.ceil(cut / div))) + ' // how long a note rings after its written length. Held notes are cut at the next note and ring on\n' +
    'let decay_per_second = 0.25\n\n' +
    'let song = [[\n' + lines.join('\n], [\n') + '\n]]\n'
}
