import score from './score.txt?raw'
import scoreCMajor from './score_cmajor.txt?raw'

const PRE = `base_freq = 220 * 2**(3/12)
beat_duration = 0.144
edo = null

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

wavetables = [wt1, wt2]

song = `

const POST = `
for (let i = 0; i < song[1].length; i++) {
  const it = song[1][i]
  if (typeof it == 'number') song[1][i] = it / 2
  else if (Array.isArray(it) && it.length >= 2) song[1][i] = it.map(x => x / 2)
}
`

export const BACH_TEMPLATE = PRE + score.trim() + '\n' + POST

const CMAJOR_PRE = `base_freq = 261.63
beat_duration = 0.2
edo = null

sustain_beats = 5
decay_per_second = 0.16
attack_cycles = 0.5
release_beats = 4
accent = false
final_fade_notes = 16

song = [[
`

const CMAJOR_POST = `]]

let piano = {}
for (let i = 1; i < 16; i++) piano[i] = 0.3**i
for (let i = 1; i < 16; i += 2) piano[i] += 0.5**i

wavetables = [buildWavetable(piano)]
`

export const BACH_CMAJOR_TEMPLATE = CMAJOR_PRE + scoreCMajor.replace(/\s+$/, '') + '\n' + CMAJOR_POST

export const STARTER_TEMPLATE = `base_freq = 220 * 2**(3/12)
beat_duration = 0.3

song = [[
  [1],
  1, 9/8, 6/5, 4/3, 3/2, 8/5, 9/5, 2,
  [2], [3/2, 15/8], [2, 5/2],
]]
`
