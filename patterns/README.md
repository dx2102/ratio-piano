# Pattern summary (DRAFT OUTLINE)

> Draft outline with examples and audio. The patterns are the ones from my progress report. The text still needs to be written in my own words before submission; remove this note then.

Each pattern has one example from the J. S. Bach C major prelude (public domain), as an A/B pair in `audio/`:
A is my transcription as written, B changes one pitch class in the marked bars. A and B of a pair share one peak level, so loudness can be compared. To regenerate: `node scripts/export_patterns.mjs` (the table of examples is at the top of that script).

Bars count from 1; one bar is 3.2 s. Intervals below are between pitch classes (octaves ignored), with the size in cents.

## 1. Dominant seventh: the second degree is 9/8

- Statement: in a dominant (seventh) chord, write the second degree as 9/8. This keeps a pure fifth with the root G, and gives up the pure minor third with the seventh F.
- Example: bar 18 (G7: G D G B F). Audio: `p1-a.mp3` (D = 9/8), `p1-b.mp3` (D = 10/9). Excerpt: bars 18-19.
- Facts:
  - D = 9/8: with G 3/2 (702c), with B 5/3 (884c), with F 32/27 (294c).
  - D = 10/9: with G 40/27 (680c, wolf fifth), with B 27/16 (906c), with F 6/5 (316c).
- TODO: what to listen for.

## 2. ii chord (F and A, no G): the second degree is 10/9

- Statement: when D sounds with F 4/3 and A 5/3 and there is no G, write it as 10/9: a pure minor third with F and a pure fifth with A.
- Example: bar 17 (Dm7: D F A C F). Audio: `p2-a.mp3` (D = 10/9), `p2-b.mp3` (D = 9/8). Excerpt: bars 16-17.
- Facts:
  - D = 10/9: with F 6/5 (316c), with A 3/2 (702c), with C 9/5 (1018c).
  - D = 9/8: with F 32/27 (294c), with A 40/27 (680c, wolf fifth), with C 16/9 (996c).

## 3. A common tone does not move by a comma

- Statement: exception to pattern 2. When D is a common tone between two chords and one of them needs 9/8, D stays 9/8 in both, instead of moving by a syntonic comma (81/80, 21.5c) at the chord change.
- Example: bars 13-14 (Dm/F: F A D, then Bdim7/F: F Ab D F B). Audio: `p3-a.mp3` (D = 9/8 in both bars, as written), `p3-b.mp3` (D = 10/9 in bar 13, so it moves up a comma into bar 14).
- Facts:
  - Bar 13, D = 9/8: with A 27/20 (520c, wolf fourth), with F 27/16 (906c). D = 10/9: with A 4/3 (498c), with F 5/3 (884c).
  - Bar 14 needs 9/8: D = 9/8 gives B 5/3 (884c); D = 10/9 would give B 27/16 (906c).
  - This was the reason for all 8 places where 10/9 was simpler in every interval but I chose 9/8 (bars 10 and 13 in the analysis).
- Counterexample to discuss: bars 17-18 (Dm7 to G7). There D does move by a comma, 10/9 to 9/8. TODO: decide whether this contradicts the pattern, or why it is different (for example the D is in the bass and starts a new bar).

## 4. Diminished seventh: the second degree is 9/8

- Statement: in the diminished seventh chord (B D F Ab), write D as 9/8. Both spellings form some complex interval, but the total complexity favors 9/8, which agrees with my choices. This may be the same reason as pattern 1: the diminished seventh works like a dominant, and D follows G.
- Example: bar 23 (B D F Ab over C), followed by G7 in bar 24. Audio: `p4-a.mp3` (D = 9/8), `p4-b.mp3` (D = 10/9 in bar 23, then 9/8 in bar 24 as written).
- Facts:
  - D = 9/8: with B 6/5 (316c), with F 27/16 (906c), with Ab 45/32 (590c), with C 9/8 (204c).
  - D = 10/9: with B 32/27 (294c), with F 5/3 (884c), with Ab 25/18 (569c), with C 10/9 (182c).

## 5. 7/5 for the augmented fourth

- Statement: 7/5 contains the prime 7, but it is close to the 12-TET augmented fourth and can stand in for it.
- Example: bar 6 (D7/C: C D F# A D), F# written as 7/5. Audio: `p5-a.mp3` (F# = 7/5), `p5-b.mp3` (F# = 45/32). Excerpt: bars 6-7.
- Facts:
  - Sizes: 7/5 is 582.5c, 45/32 is 590.2c, 25/18 is 568.7c, the 12-TET augmented fourth is 600c.
  - F# = 7/5: with C 7/5, with D 56/45 (379c), with A 25/21 (302c).
  - F# = 45/32: with C 45/32, with D 5/4 (386c), with A 32/27 (294c).
- TODO: 45/32 is closer to 600c than 7/5, so the reason is probably not closeness to 12-TET alone. Decide how to state this.

## 6. (Candidate, not decided) The seventh of V7 stays 4/3

- Statement: in G7, the seventh F stays the plain 4/3 (16/9 above G), not 27/20 (9/5 above G). From the observation in my proposal; the practice page asks this question.
- Example: bar 18 (G7). Audio: `p6-a.mp3` (F = 4/3), `p6-b.mp3` (F = 27/20).
- Facts:
  - F = 4/3: with G 16/9 (996c), with D 32/27 (294c), with B 64/45 (610c).
  - F = 27/20: with G 9/5 (1018c), with D 6/5 (316c), with B 36/25 (631c).
- TODO: keep this as pattern 6, or pick another one.

## Other material

- Bach C minor bars 49-50: the right hand writes D as 9/8 and the left hand as 10/9, and the ringing of one overlaps the next. Total complexity says both should be 10/9, but by ear the current version sounds least odd. A concrete case that complexity does not explain.
- Data for all second degrees: `analysis/second-degree.md` (wolf intervals) and `analysis/second-degree-complexity.md` (complexity). Choosing the simpler spelling in total matches my choice in 282 of 370 places (85 wrong, 3 ties).
