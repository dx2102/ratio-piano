import score from './score.txt?raw'
import scoreCMajor from './score_cmajor.txt?raw'

const PRE = `let base_freq = 220 * 2**(3/12)
let beat_duration = 0.144
let edo = null

let piano = {}
for (let i = 1; i < 13; i++) piano[i] = 0.5**i
for (let i = 1; i < 13; i += 2) piano[i] += 0.6**i
let s = 0
for (let k in piano) s += piano[k]
for (let k in piano) piano[k] /= s
for (let k in piano) piano[k] /= (+k)**0.1
const wt1 = buildWavetable(piano)

piano = {}
for (let i = 1; i < 17; i++) piano[i] = 0.5**i
s = 0
for (let k in piano) s += piano[k]
for (let k in piano) piano[k] /= s
for (let k in piano) piano[k] /= (+k)**0.1
const wt2 = buildWavetable(piano)

let wavetables = [wt1, wt2]

let song = `

const POST = `
for (let i = 0; i < song[1].length; i++) {
  const it = song[1][i]
  if (typeof it == 'number') song[1][i] = it / 2
  else if (Array.isArray(it) && it.length >= 2) song[1][i] = it.map(x => x / 2)
}
`

export const BACH_TEMPLATE = PRE + score.trim() + '\n' + POST

const CMAJOR_PRE = `let base_freq = 261.63
let beat_duration = 0.2
let edo = null

let sustain_beats = 5
let decay_per_second = 0.16
let attack_cycles = 0.5
let release_beats = 4
let accent = false
let final_fade_notes = 16

let song = `

const CMAJOR_POST = `

let piano = {}
for (let i = 1; i < 16; i++) piano[i] = 0.3**i
for (let i = 1; i < 16; i += 2) piano[i] += 0.5**i

let wavetables = [buildWavetable(piano)]
`

export const BACH_CMAJOR_TEMPLATE = CMAJOR_PRE + scoreCMajor.trim() + CMAJOR_POST

export const STARTER_TEMPLATE = `let base_freq = 220 * 2**(3/12)
let beat_duration = 0.3

let song = [[
  [1],
  1, 9/8, 6/5, 4/3, 3/2, 8/5, 9/5, 2,
  [2], [3/2, 15/8], [2, 5/2],
]]
`
