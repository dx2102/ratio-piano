// Question making and grading for the practice page. No DOM, so it can be tested in node (scripts/test_quiz.mjs)
import { runUserCode, planScore, forceTuning, SR } from './engine.js'

// ---------- Ratio helpers ----------

// Ratios in a score are computed as floats; recover the fraction with continued fractions. Denominators in scores are small, so maxDen is plenty
export function toFraction(x, maxDen = 100000) {
  let [h0, h1, k0, k1] = [0, 1, 1, 0]
  let v = x
  for (let i = 0; i < 40; i++) {
    const a = Math.floor(v)
    ;[h0, h1] = [h1, a * h1 + h0]
    ;[k0, k1] = [k1, a * k1 + k0]
    if (k1 > maxDen) return [h0, k0]
    if (Math.abs(h1 / k1 - x) < 1e-9 * x) return [h1, k1]
    v = 1 / (v - a)
  }
  return [h1, k1]
}

export function fmtRatio(x) {
  const [a, b] = toFraction(x)
  return b === 1 ? String(a) : a + '/' + b
}

// Move into the octave [1, 2). 0 (a rest) and negative values are returned unchanged, otherwise the loops below would never end
export function octaveReduce(x) {
  if (!(x > 0) || !isFinite(x)) return x
  while (x >= 2) x /= 2
  while (x < 1) x *= 2
  return x
}

export const cents = (x) => 1200 * Math.log2(x)

// ---------- Wolf intervals ----------

// An interval within WOLF_CENTS of one of these pure intervals, but not equal to it, is a wolf.
// A syntonic comma (81/80) is about 21.5 cents, so a wrong choice between 9/8 and 10/9 is caught, while normal intervals like 6/5 and 5/4 are not confused
const PURE = [1, 6 / 5, 5 / 4, 4 / 3, 3 / 2, 8 / 5, 5 / 3, 2]
const WOLF_CENTS = 30

function is5Limit(x) {
  for (let n of toFraction(x)) {
    for (const p of [2, 3, 5]) while (n % p === 0) n /= p
    if (n !== 1) return false
  }
  return true
}

// Whether the interval between two notes is a wolf. If so, returns { interval, pure, off } (off in cents, positive means wider than pure).
// Only intervals with primes 2, 3 and 5 are checked: ones with 7 (like 7/5) were chosen on purpose in the transcription, and how far they are from a pure interval is a separate question
export function wolfBetween(r1, r2) {
  const iv = octaveReduce(Math.max(r1, r2) / Math.min(r1, r2))
  if (!is5Limit(iv)) return null
  for (const p of PURE) {
    const off = cents(iv / p)
    if (Math.abs(off) < 0.5) return null
    if (Math.abs(off) < WOLF_CENTS) return { interval: iv, pure: p, off }
  }
  return null
}

// Tolerance (seconds) for overlap checks. Note starts are floored to samples, so they can be up to one sample (1/SR s) earlier than in the score;
// with too small a tolerance, a note that has just ended would still count as overlapping
const EPS = 1e-3

// Notes sounding together with target: their audible spans overlap, and it is not target itself.
// The span [t0, t1] comes from loadPiece: in a broken chord the earlier notes are still ringing, so the written duration alone is not enough
export function overlapping(notes, target) {
  return notes.filter((n) => n !== target && n.t0 < target.t1 - EPS && n.t1 > target.t0 + EPS)
}

// The two notes overlap in written duration (held together), not just through ringing
export function heldTogether(a, b) {
  return a.t0 < b.t0 + b.dur - EPS && a.t0 + a.dur > b.t0 + EPS
}

// If target were changed to ratio, list the wolf intervals it would form with the notes sounding with it, one per pitch.
// held means the two notes overlap in written duration (held together); otherwise an earlier note is only still ringing.
// In fast melodies ringing easily pulls in passing notes, so the UI grades only by held pairs and shows the rest for reference
export function wolvesFor(notes, target, ratio) {
  const byPitch = new Map()
  for (const n of overlapping(notes, target)) {
    const w = wolfBetween(ratio, n.ratio)
    if (!w) continue
    const held = heldTogether(n, target)
    const key = fmtRatio(n.ratio)
    const old = byPitch.get(key)
    if (!old || (held && !old.held)) byPitch.set(key, { ...w, with: n.ratio, held })
  }
  return [...byPitch.values()].sort((a, b) => b.held - a.held || a.with - b.with)
}

// ---------- Ratios that are too complex ----------

// How complex an interval is: reduce the actual ratio of the two notes (no octave reduction, the 2s are part of the ratio) to lowest terms p/q and look at p*q.
// Above COMPLEX_LIMIT it counts as too complex. Common pure intervals are mostly at most 240 (16/15), wolves mostly far above
// (27/16 is 432, 40/27 is 1080, 81/80 is 6480), so a wolf is just one kind of "too complex".
// Exception: when the two notes are far apart, the extra factors of 2 cancel and make a wolf look simple. The wolf fourth 27/20 two octaves up is 27/5, only 135, and is not flagged.
// The visualization only labels neighboring notes, so such wide pairs rarely show up. The 300 line comes from statistics over the 5 demos, not from any published standard
export const COMPLEX_LIMIT = 300

export function tooComplex(r1, r2) {
  const interval = Math.max(r1, r2) / Math.min(r1, r2)
  const [p, q] = toFraction(interval)
  if (p * q <= COMPLEX_LIMIT) return null
  return { interval, nd: p * q, wolf: wolfBetween(r1, r2) } // wolf: when within 30 cents of a pure interval, how far off it is
}

// If target were changed to ratio, list the too complex ratios with the notes sounding with it, one per pitch. held means the same as in wolvesFor
export function complexFor(notes, target, ratio) {
  const byPitch = new Map()
  for (const n of overlapping(notes, target)) {
    const c = tooComplex(ratio, n.ratio)
    if (!c) continue
    const held = heldTogether(n, target)
    const key = fmtRatio(n.ratio)
    const old = byPitch.get(key)
    if (!old || (held && !old.held)) byPitch.set(key, { ...c, with: n.ratio, held })
  }
  return [...byPitch.values()].sort((a, b) => b.held - a.held || a.with - b.with)
}

// ---------- Pieces and excerpts ----------

// The audible span [t0, t1] (seconds) of each note: at least the written duration; after that it decays by decay_per_second,
// and counts as sounding while above 1/4 of its starting loudness (no longer than what the engine renders). The visualization uses it too
export function withAudibleSpan(notes, decayPerSec = 0.02) {
  const ring = decayPerSec < 1 ? Math.log(0.25) / Math.log(decayPerSec) : Infinity
  return notes.map((n) => {
    const t0 = n.start / SR
    return { ...n, t0, t1: t0 + Math.max(n.dur, Math.min(n.nSamp / SR, ring)) }
  })
}

// Preprocess a piece: run the score code once to get its variables and notes. demo is { id, name, code }.
// Tuning marks are removed up front and the whole piece is just intonation. Removing marks changes item indices, so later note replacement must use this same song
export function loadPiece(demo) {
  const vars = forceTuning(runUserCode(demo.code), null)
  const notes = withAudibleSpan(planScore(vars), vars.decay_per_second ?? 0.02)
  let end = 0
  for (const n of notes) end = Math.max(end, n.t0 + n.dur)
  return { demo, vars, notes, end }
}

// All excerpts [start, end] (seconds) that are beats long and start at a bar line.
// Beats per bar come from beats_per_bar in the score (default 4); bar_offset is the number of pickup beats (the beat where the first full bar starts)
export function barWindows(pc, beats) {
  const beat = pc.vars.beat_duration ?? 0.144
  const barLen = (pc.vars.beats_per_bar ?? 4) * beat
  const off = (pc.vars.bar_offset ?? 0) * beat
  const len = beats * beat
  const out = []
  for (let t = off; t + len <= pc.end + EPS; t += barLen) out.push([t, t + len])
  if (!out.length) out.push([0, Math.min(pc.end, len)]) // the whole piece is shorter than an excerpt
  return out
}

// Notes you can hear in an excerpt: those starting inside it, plus earlier ones whose written duration carries into it (the engine continues them from the start of the excerpt
// without a new attack, see renderScore in engine.js). Questions, grading and complexity all use only these notes, so they match what is played
export const notesIn = (notes, win) => notes.filter((n) => n.t0 < win[1] - EPS && n.t0 + n.dur > win[0] + EPS)
// Position on the progress bar (seconds from the start of the excerpt). Notes carried in from before the excerpt are drawn at the left edge
const markAt = (n, win) => Math.max(0, n.t0 - win[0])
const octaveOf = (r) => r / octaveReduce(r)
const sameClass = (a, b) => Math.abs(cents(octaveReduce(a) / octaveReduce(b))) < 0.5
const inGroup = (r, group) => group.some((g) => sameClass(r, g))

// Copy song, replacing each note in notes with the ratio fn(note) returns (in a chord, only that one note)
export function replaceNotes(song, notes, fn) {
  const s = song.map((part) => part.slice())
  for (const n of notes) {
    const it = s[n.part][n.item]
    if (Array.isArray(it)) {
      const c = it.slice()
      c[n.k] = fn(n)
      s[n.part][n.item] = c
    } else {
      s[n.part][n.item] = fn(n)
    }
  }
  return s
}

const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length)]

function shuffle(arr, rnd) {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Pick random pieces and excerpts (beats long) until tryOne can make a question (returns non-null), at most tries times. Returns null if none works
function search(pieces, beats, rnd, tryOne, tries = 120) {
  if (!pieces.length) return null
  for (let i = 0; i < tries; i++) {
    const pc = pick(pieces, rnd)
    const win = pick(barWindows(pc, beats), rnd)
    const q = tryOne(pc, win)
    if (q) return { piece: pc, clip: win, ...q }
  }
  return null
}

// How the notes are written in the transcription and how many times each, for example 9/8 three times and 10/9 once (joining is left to the UI, since Chinese uses different commas)
function writtenAs(notes) {
  const m = new Map()
  for (const n of notes) {
    const k = fmtRatio(octaveReduce(n.ratio))
    m.set(k, (m.get(k) || 0) + 1)
  }
  return [...m].map(([k, v]) => k + ' ×' + v)
}

// Focus chord: the target note (changed to ratio) plus the notes sounding with it (notes are the notes in the excerpt), each held for sec seconds with slower decay so the beating is easy to hear
export function focusVars(pc, notes, target, ratio, sec = 3) {
  const beat = pc.vars.beat_duration ?? 0.144
  const others = overlapping(notes, target).filter((n) => !sameClass(n.ratio, target.ratio))
  const ratios = [...new Set([ratio, ...others.map((n) => n.ratio)])]
  return {
    ...pc.vars,
    song: ratios.map((r) => [[sec / beat], r]),
    decay_per_second: 0.5,
    decay_beats: 0.3 / beat,
    final_fade_notes: 0,
    accent: false,
  }
}

// ---------- Type 1: just intonation or N-tone equal temperament ----------

export function makeEdo(pieces, beats, edos, rnd = Math.random) {
  return search(pieces, beats, rnd, (pc, win) => {
    // With only the tonic and its octaves, both versions are identical and no question can be made (happens with very short excerpts)
    if (!notesIn(pc.notes, win).some((n) => !sameClass(n.ratio, 1))) return null
    const edo = pick(edos, rnd)
    const jiFirst = rnd() < 0.5
    const ji = pc.vars
    const et = forceTuning(pc.vars, edo)
    return { type: 'edo', edo, options: jiFirst ? [ji, et] : [et, ji], answer: jiFirst ? 0 : 1 }
  })
}

// ---------- Types 2 to 4: which ratio does the mystery version use ----------

// Each group of candidates is several spellings of one scale degree (relative to the tonic). match lists the spellings whose notes can be used (default: the candidates):
// both tritone types use notes written as 7/5, 45/32 or 25/18, with different candidates. 7/5 and 45/32 are only 7.7 cents apart and very hard to hear.
// seventh is used only while the dominant 3/2 is sounding; then the spellings 4/3, 27/20 and 21/16 of the fourth degree are the sevenths 16/9, 9/5 and 7/4 of the dominant seventh chord on 3/2
const TRITONES = [7 / 5, 45 / 32, 25 / 18]
export const ID_TYPES = {
  second: { group: [9 / 8, 10 / 9] },
  tritone25: { group: [7 / 5, 25 / 18], match: TRITONES },
  tritone45: { group: [7 / 5, 45 / 32], match: TRITONES },
  seventh: {
    group: [4 / 3, 27 / 20, 21 / 16],
    asSeventh: { [fmtRatio(4 / 3)]: '16/9', [fmtRatio(27 / 20)]: '9/5', [fmtRatio(21 / 16)]: '7/4' },
    needs: (notes, n) => overlapping(notes, n).some((m) => sameClass(m.ratio, 3 / 2)),
  },
}

// Patterns from the pattern summary (patterns/README.md) that a question can point to after it is answered.
// The numbers match the summary. The text is shown through t(), so the Chinese translations are in i18n.js
export const PATTERNS = {
  1: 'In a dominant chord, the second degree is 9/8, which keeps a pure fifth with the root 3/2.',
  2: 'With 4/3 and 5/3 and no 3/2 (a ii chord), the second degree is 10/9, which makes a pure 6/5 and 3/2 with them.',
  3: 'A common tone between two chords does not move by a comma.',
  5: '7/5 can stand in for the augmented fourth.',
}

// Which pattern a question is about. For 9/8 or 10/9 it depends on what sounds with the target note
function patternFor(type, notes, target) {
  if (type === 'tritone25' || type === 'tritone45') return 5
  if (type !== 'second') return null
  const around = overlapping(notes, target)
  if (around.some((m) => sameClass(m.ratio, 3 / 2))) return 1
  if (around.some((m) => sameClass(m.ratio, 4 / 3)) && around.some((m) => sameClass(m.ratio, 5 / 3))) return 2
  return null
}

// Replace every note of the group in the excerpt with the same candidate (each keeps its octave), one version per candidate; one of them is picked at random as the mystery version.
// Types with needs (the seventh) only replace notes that meet it: a fourth degree not sounding with 3/2 is not in the dominant seventh chord and stays as transcribed
export function makeIdentify(pieces, beats, type, rnd = Math.random) {
  const spec = ID_TYPES[type]
  return search(pieces, beats, rnd, (pc, win) => {
    const inWin = notesIn(pc.notes, win)
    const match = spec.match ?? spec.group
    const members = inWin.filter((n) => inGroup(n.ratio, match) && (!spec.needs || spec.needs(inWin, n)))
    const targets = members.filter((n) => overlapping(inWin, n).some((m) => !inGroup(m.ratio, match)))
    if (!targets.length) return null
    const target = pick(targets, rnd)
    const others = inWin.filter((n) => !members.includes(n))
    const options = spec.group.map((g) => {
      return {
        ratio: g,
        label: fmtRatio(g),
        aboveG: spec.asSeventh ? spec.asSeventh[fmtRatio(g)] : null, // seventh question: this note's ratio above the dominant 3/2 (16/9, 9/5, 7/4)
        vars: { ...pc.vars, song: replaceNotes(pc.vars.song, members, (n) => g * octaveOf(n.ratio)) },
        focus: focusVars(pc, inWin, target, g * octaveOf(target.ratio)),
        issues: complexFor([...others, target], target, g * octaveOf(target.ratio)),
      }
    })
    return {
      type,
      target,
      marks: members.map((n) => markAt(n, win)),
      targetMark: markAt(target, win), // focus plays the chord at this note, drawn bold on the progress bar
      pattern: patternFor(type, inWin, target),
      written: writtenAs(members),
      options,
      answer: Math.floor(rnd() * options.length),
    }
  })
}

// ---------- Type 5: did the common tone move ----------

// Pick a pitch class that appears at least 3 times and spans at least half the excerpt. One version writes all of them like the first occurrence (fixed),
// the other multiplies or divides the ones from the middle on by a syntonic comma 81/80 (moved). The question is which version stays fixed
export function makeCommonTone(pieces, beats, rnd = Math.random) {
  return search(pieces, beats, rnd, (pc, win) => {
    const inWin = notesIn(pc.notes, win)
    const byClass = new Map()
    for (const n of inWin) {
      const k = fmtRatio(octaveReduce(n.ratio))
      if (!byClass.has(k)) byClass.set(k, [])
      byClass.get(k).push(n)
    }
    const ok = [...byClass.values()].filter((ns) => {
      const ts = ns.map((n) => Math.max(n.t0, win[0]))
      return ns.length >= 3 && Math.max(...ts) - Math.min(...ts) >= (win[1] - win[0]) / 2
    })
    if (!ok.length) return null
    const members = pick(ok, rnd).sort((a, b) => a.t0 - b.t0)
    const base = octaveReduce(members[0].ratio)
    const mid = (members[0].t0 + members[members.length - 1].t0) / 2
    const comma = rnd() < 0.5 ? 81 / 80 : 80 / 81
    const fixed = { ...pc.vars, song: replaceNotes(pc.vars.song, members, (n) => base * octaveOf(n.ratio)) }
    const moved = { ...pc.vars, song: replaceNotes(pc.vars.song, members, (n) => base * octaveOf(n.ratio) * (n.t0 >= mid ? comma : 1)) }
    const fixedFirst = rnd() < 0.5
    const marks = members.filter((n) => n.t0 >= mid).map((n) => markAt(n, win))
    return {
      type: 'common',
      pattern: 3,
      note: fmtRatio(base),
      comma,
      marks, // where one version moved (red marks on the progress bar)
      sameMarks: members.filter((n) => n.t0 < mid).map((n) => markAt(n, win)), // where both versions are the same (gray marks)
      moveAt: marks[0], // the first moved note, not the midpoint: there may be no note at the midpoint
      written: writtenAs(members),
      options: fixedFirst ? [fixed, moved] : [moved, fixed],
      answer: fixedFirst ? 0 : 1,
    }
  })
}

// ---------- Type 6: labeling ----------

// When grouping by 12-TET semitone, take the octave as [-50 cents, 1150 cents) instead of [1, 2):
// ratios close to 2 like 35/18 and 63/32 round to the tonic, so treat them as 35/36 and 63/64, slightly below 1. Otherwise the replaced note would be almost an octave too high
const ST_TOP = 2 ** (11.5 / 12)
export const stReduce = (r) => { const x = octaveReduce(r); return x >= ST_TOP ? x / 2 : x }
const stOctave = (r) => r / stReduce(r)
export const semitoneOf = (r) => Math.round(12 * Math.log2(stReduce(r))) || 0 // || 0 turns -0 into 0

// Candidates for each scale degree (one 12-TET semitone): ratios with only primes 2, 3, 5 and 7, numerator and denominator at most 256,
// the first few by increasing p*q. Used to find the simplest spelling
const CANDIDATES = (() => {
  const by = Array.from({ length: 12 }, () => [])
  const smooth = (n) => { for (const p of [2, 3, 5, 7]) while (n % p === 0) n /= p; return n === 1 }
  for (let q = 1; q <= 256; q++) {
    if (!smooth(q)) continue
    for (let p = q; p < 2 * q; p++) {
      if (!smooth(p)) continue
      let a = p, b = q
      while (b) [a, b] = [b, a % b]
      if (a !== 1) continue
      const r = stReduce(p / q)
      by[semitoneOf(r)].push(r)
    }
  }
  return by.map((rs) => rs.sort((x, y) => { const [a, b] = toFraction(x), [c, d] = toFraction(y); return a * b - c * d }).slice(0, 6))
})()

// Total complexity of the note pairs in the excerpt that involve the labeled notes (sounding together): log2(p*q) of the actual ratio.
// choice[i] is the ratio given for the i-th labeled degree (moved into one octave with stReduce); every note of that degree in the excerpt is replaced with it (keeping its octave).
// With choice null nothing is replaced, and each note is scored as written in the transcription
export function labelScore(q, choice) {
  const map = new Map()
  q.slots.forEach((s, i) => s.members.forEach((n) => map.set(n, choice ? choice[i] * stOctave(n.ratio) : n.ratio)))
  const ns = notesIn(q.piece.notes, q.clip)
  let sum = 0
  for (let i = 0; i < ns.length; i++) {
    for (let j = i + 1; j < ns.length; j++) {
      const a = ns[i], b = ns[j]
      if (!map.has(a) && !map.has(b)) continue
      if (!(a.t0 < b.t1 - EPS && b.t0 < a.t1 - EPS)) continue
      const ra = map.get(a) ?? a.ratio
      const rb = map.get(b) ?? b.ratio
      const [p, r] = toFraction(Math.max(ra, rb) / Math.min(ra, rb))
      sum += Math.log2(p * r)
    }
  }
  return sum
}

export function labelVars(q, choice) {
  const map = new Map()
  q.slots.forEach((s, i) => s.members.forEach((n) => map.set(n, choice[i] * stOctave(n.ratio))))
  return { ...q.piece.vars, song: replaceNotes(q.piece.vars.song, [...map.keys()], (n) => map.get(n)) }
}

// Pick k scale degrees for the user to label (ambiguous ones like 9/8 vs 10/9 first), and compute the complexity of the transcription and the simplest of all candidate combinations
export function makeLabel(pieces, beats, rnd = Math.random, k = 3) {
  const AMBIG = [9 / 8, 10 / 9, 4 / 3, 27 / 20, 5 / 3, 27 / 16, 6 / 5, 32 / 27, 16 / 9, 9 / 5, 7 / 4, 7 / 5, 45 / 32, 25 / 18]
  return search(pieces, beats, rnd, (pc, win) => {
    const inWin = notesIn(pc.notes, win)
    // Every note of a semitone in the excerpt (including ones not sounding with others), so nothing is left half replaced
    const membersOf = (st) => inWin.filter((n) => semitoneOf(n.ratio) === st)
    const spellings = (st) => [...new Set(membersOf(st).map((n) => stReduce(n.ratio)))]
    const byClass = new Map()
    for (const n of inWin) {
      if (!overlapping(inWin, n).length) continue
      const st = semitoneOf(n.ratio)
      // The user gives one ratio per semitone, so skip semitones the transcription spells two ways
      // (for example 9/8 once and 10/9 once): no single answer could match it, and "Simplest" would come out more complex than the transcription
      if (spellings(st).length > 1) continue
      if (!byClass.has(st)) byClass.set(st, [])
      byClass.get(st).push(n)
    }
    if (byClass.size < 2) return null
    const keys = shuffle([...byClass.keys()], rnd)
      .sort((a, b) => byClass.get(b).some((n) => inGroup(n.ratio, AMBIG)) - byClass.get(a).some((n) => inGroup(n.ratio, AMBIG)))
      .slice(0, k)
    const slots = keys.sort((a, b) => a - b).map((st) => {
      const members = membersOf(st)
      // The transcription's own spelling is always a candidate, so the simplest choice is never more complex than it
      const own = spellings(st)[0]
      const candidates = CANDIDATES[st].some((c) => Math.abs(c - own) < 1e-12) ? CANDIDATES[st] : [...CANDIDATES[st], own]
      return { semitone: st, members, written: writtenAs(members), candidates }
    })
    const q = { type: 'label', piece: pc, clip: win, slots }
    // Simplest: try every combination of candidates (3 degrees with 6 or 7 candidates each, at most 343)
    let best = null
    const walk = (i, cur) => {
      if (i === slots.length) {
        const v = labelScore(q, cur)
        if (!best || v < best.score - 1e-9) best = { score: v, choice: cur.slice() }
        return
      }
      for (const c of slots[i].candidates) { cur.push(c); walk(i + 1, cur); cur.pop() }
    }
    walk(0, [])
    return { type: 'label', slots, originalScore: labelScore(q, null), best,
      marks: slots.flatMap((s) => s.members.map((n) => markAt(n, win))) }
  })
}

// A ratio typed by the user: turn it into a fraction and move it into one octave with stReduce. Rounded to 12-TET it must be the original semitone
export function parseRatio(text) {
  const m = String(text).trim().match(/^(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?$/)
  if (!m) return null
  const v = m[2] ? +m[1] / +m[2] : +m[1]
  return v > 0 && isFinite(v) ? stReduce(v) : null
}
