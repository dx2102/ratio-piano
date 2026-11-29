// Twinkle Twinkle Little Star, traditional melody from the French song "Ah! vous dirai-je, maman" (18th century), composer unknown

let base_freq = 220 * 2**(3/12)
let beat_duration = 0.5
let beats_per_bar = 4 // the practice page starts excerpts at bar lines

let song = [[
  [1], 1, 1, 3/2, 3/2,
  [1], 5/3, 5/3, [2], 3/2,
  [1], 4/3, 4/3, 5/4, 5/4,
  [1], 9/8, 9/8, [2], 1,
], [
  [1/2], 1, 3/2, 5/4, 3/2, 1, 3/2, 5/4, 3/2,
  [1/2], 1, 5/3, 4/3, 5/3, 1, 3/2, 5/4, 3/2,
  [1/2], 15/16, 3/2, 9/8, 3/2, 1, 3/2, 5/4, 3/2,
  [1/2], 15/16, 3/2, 9/8, 3/2, [4], [1, 5/4],
]]

song[1] = shiftPitch(song[1], 1/2)
