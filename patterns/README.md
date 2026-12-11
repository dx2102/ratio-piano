# Pattern summary (DRAFT)

> Draft text written with Claude Code from my notes, for me to revise in my own words before submission; remove this note then.

These are the patterns I follow when I write ratios for a piece that was composed in 12-TET. They come from transcribing six pieces by hand and from the places where my choices disagree with the analysis scripts (`analysis/`). Choosing the spelling that is simpler in total, as measured by the scripts, matches my choice in 282 of 370 second degrees (85 do not match, 3 are ties). The patterns below explain most of the places where I chose otherwise.

Each pattern has one example from the J. S. Bach C major prelude (public domain), as an A/B pair in `audio/`: A is my transcription as written, B changes one pitch class in the marked bars. A and B of a pair share one peak level, so loudness can be compared. To regenerate: `node scripts/export_patterns.mjs` (the table of examples is at the top of that script).

Bars count from 1; one bar is 3.2 s. The tonic C is 261.63 Hz. Intervals below are between pitch classes (octaves ignored), with the size in cents. Complexity of a ratio p/q in lowest terms is log2(p*q).

## 1. Dominant seventh: the second degree is 9/8

- Statement: in a dominant (seventh) chord, write the second degree D as 9/8. This keeps a pure fifth with the root G, and gives up the pure minor third with the seventh F.
- Example: bar 18 (G7: G D G B F). Audio: `p1-a.mp3` (D = 9/8), `p1-b.mp3` (D = 10/9). Excerpt: bars 18-19.
- Facts:
  - D = 9/8: with G 3/2 (702c), with B 5/3 (884c), with F 32/27 (294c).
  - D = 10/9: with G 40/27 (680c, wolf fifth), with B 27/16 (906c), with F 6/5 (316c).
- What to listen for: in B the low G (98 Hz) and the D above it beat at about 3.6 times per second (the third partial of G against the second partial of D). In A the fifth is still. The minor third F-D is impure in A, but it is in the upper part of the chord and much harder to hear.

## 2. ii chord (F and A, no G): the second degree is 10/9

- Statement: when D sounds with F 4/3 and A 5/3 and there is no G, write it as 10/9: a pure minor third with F and a pure fifth with A.
- Example: bar 17 (Dm7: D F A C F). Audio: `p2-a.mp3` (D = 10/9), `p2-b.mp3` (D = 9/8). Excerpt: bars 16-17.
- Facts:
  - D = 10/9: with F 6/5 (316c), with A 3/2 (702c), with C 9/5 (1018c).
  - D = 9/8: with F 32/27 (294c), with A 40/27 (680c, wolf fifth), with C 16/9 (996c).
- What to listen for: in B the bass D and the A above it beat at about 5.5 times per second. Patterns 1 and 2 together say that 9/8 marks a D that belongs to the G chord and 10/9 marks a D that belongs to the D minor chord.

## 3. A common tone does not move by a comma, unless the bass needs it

- Statement: exception to pattern 2. When D is a common tone between two chords and one of them needs 9/8, D stays 9/8 in both, instead of moving by a syntonic comma (81/80, 21.5c) at the chord change. The exception to this exception is when D is the bass of the ii chord: then the pure fifth above the bass wins and D moves.
- Example: bars 13-14 (Dm/F: F A D, then Bdim7/F: F Ab D F B). Audio: `p3-a.mp3` (D = 9/8 in both bars, as written), `p3-b.mp3` (D = 10/9 in bar 13, so it moves up a comma into bar 14).
- Facts:
  - Bar 13, D = 9/8: with A 27/20 (520c, wolf fourth), with F 27/16 (906c). D = 10/9: with A 4/3 (498c), with F 5/3 (884c).
  - Bar 14 needs 9/8: D = 9/8 gives B 5/3 (884c); D = 10/9 would give B 27/16 (906c).
  - This was the reason for all 8 places where 10/9 was simpler in every interval but I chose 9/8 (bars 10 and 13 in the analysis).
- Counterexample: bars 17-18 (Dm7 to G7). Here D does move by a comma, from 5/9 (10/9 class) in bar 17 to 9/16 (9/8 class) in bar 18, in the same octave. The difference from bars 13-14: in bar 13 the D is an inner voice over F in the bass, so keeping it at 9/8 costs a wolf fourth between two inner voices. In bar 17 the D is the bass and the root of the chord, so keeping it at 9/8 would put a wolf fifth (40/27) right above the bass, under the whole chord.

## 4. Diminished seventh: the second degree is 9/8

- Statement: in the diminished seventh chord (B D F Ab), write D as 9/8. Both spellings form some complex interval, but the total complexity favors 9/8, which agrees with my choices. This may be the same reason as pattern 1: the diminished seventh works like a dominant, and D follows G.
- Example: bar 23 (B D F Ab over C), followed by G7 in bar 24. Audio: `p4-a.mp3` (D = 9/8), `p4-b.mp3` (D = 10/9 in bar 23, then 9/8 in bar 24 as written).
- Facts:
  - D = 9/8: with B 6/5 (316c), with F 27/16 (906c), with Ab 45/32 (590c), with C 9/8 (204c).
  - D = 10/9: with B 32/27 (294c), with F 5/3 (884c), with Ab 25/18 (569c), with C 10/9 (182c).

## 5. 7/5 is close enough to the 12-TET augmented fourth

- Statement: 7/5 contains the prime 7, but it is still close to the 12-TET augmented fourth, so it can be used for it and does not sound out of place. The reason is that the errors cancel: 7/4 is 31c lower than the 12-TET minor seventh and 5/4 is 14c lower than the 12-TET major third, so 7/5 = (7/4)/(5/4) is only 17.5c lower than 600c, about as far off as an ordinary 5/4. Most intervals with 7 are far from 12-TET and sound odd for that reason; 7/5 is an exception.
- Example: bar 6 (D7/C: C D F# A D), F# written as 7/5. Audio: `p5-a.mp3` (F# = 7/5), `p5-b.mp3` (F# = 45/32). Excerpt: bars 6-7.
- Facts:
  - Sizes: 7/5 is 582.5c, 45/32 is 590.2c, 25/18 is 568.7c, the 12-TET augmented fourth is 600c. 7/5 and 45/32 are 7.7c apart.
  - Against the tonic, 7/5 is much simpler than 45/32 (p*q = 35 against 1440).
  - F# = 7/5: with C 7/5, with D 56/45 (379c), with A 25/21 (302c).
  - F# = 45/32: with C 45/32, with D 5/4 (386c), with A 32/27 (294c).
- Note: in this chord 45/32 would make a pure major third with the root D, so the choice of 7/5 here is about the relation to the tonic, not about the chord.

## 6. The seventh of V7 stays 4/3

- Statement: in the dominant seventh chord G B D F, the seventh F stays 4/3 (16/9 above G). It is not raised to 27/20 (9/5 above G) or 21/16 (7/4 above G), even though 27/20 would make a pure minor third with D.
- Example: bar 18 (G7). Audio: `p6-a.mp3` (F = 4/3), `p6-b.mp3` (F = 27/20).
- Facts:
  - In all 6 transcriptions, every fourth degree that sounds with 3/2 is written 4/3: 158 notes, 48 of them in a complete dominant seventh with 15/8. No 27/20 or 21/16 appears anywhere.
  - F = 4/3: with G 16/9 (996c), with D 32/27 (294c), with B 64/45 (610c).
  - F = 27/20: with G 9/5 (1018c), with D 6/5 (316c), with B 36/25 (631c).
  - Within the G7 chord alone, 27/20 is simpler in total, so the complexity measure does not explain this choice.
- Possible reasons: (1) F is usually a common tone from the chord before (here the Dm7 of bar 17 needs F = 4/3), so this is pattern 3 applied to F; (2) F resolves down to E 5/4, and 4/3 to 5/4 is the plain semitone 16/15, while 27/20 to 5/4 would be 27/25 (133c); (3) 16/9 above G is within 4c of the 12-TET minor seventh, 9/5 is 18c above it.
- The practice page has a question for this ("the seventh of the dominant seventh chord": 16/9, 9/5 or 7/4 above 3/2).

## Other material

- Bach C minor, around 21 s (score lines 50-51 in part 1, line 150 in part 2): part 1 writes D as 9/8 and part 2 as 10/9 (5/9), and the ringing of one overlaps the next. Total complexity says both should be 10/9, but by ear the current version sounds least odd. A concrete case that complexity does not explain.
- Data for all second degrees: `analysis/second-degree.md` (wolf intervals) and `analysis/second-degree-complexity.md` (complexity).
