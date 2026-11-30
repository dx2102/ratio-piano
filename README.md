# Ratio Piano

A just intonation web piano. Scores are JavaScript arrays where every note is a frequency ratio relative to the tonic (5/4, 3/2, 9/8, and so on).

Live site: https://ratio-piano.pages.dev/

## Running locally

    bun install
    bun run dev         # dev server
    bun run build       # single-file build in dist/index.html

## Score format

    let base_freq = 261.63
    let beat_duration = 0.2
    let song = [
      [[1], 1, 5/4, 3/2, [2], 2],   // part 1: [n] sets the length of the following notes in beats
      [[4], [1/2, 3/4]],            // part 2: an array of ratios is a chord, 0 is a rest
    ]

Inside a part, `{ edo: 12 }` rounds the following notes to 12-TET and `{ edo: null }` switches back to just intonation.

## Features

- Practice page (target button in the sidebar). Questions are cut from a random excerpt that starts at a bar line and lasts a chosen number of beats (set `beats_per_bar` in a score; the default is 4), taken from all examples, all your scores, or one score. Question types:
  - Just intonation or N-tone equal temperament (you choose N, for example 12, 19, 31).
  - Identify the ratio: 9/8 or 10/9; 7/5 or 25/18; the seventh of the dominant seventh chord built on 3/2 (4/3, 27/20 or 21/16, which are 16/9, 9/5 and 7/4 above 3/2); and, hardest, 7/5 or 45/32 (only 7.7 cents apart). In the mystery version every such note in the excerpt uses the same candidate (for the seventh, only the notes that sound with 3/2); listen to it and compare it with the candidates. "Focus" plays only the chord at one of the marked notes (shown bold), held for a few seconds.
  - Did the common tone move: one version keeps a repeated note fixed, the other moves it by 81/80 halfway.
  - Label the ratios: give ratios to a few notes so that the excerpt rounds to the same 12-TET notes, then compare the complexity (log2 of p x q) with the transcription and with the simplest choice.
- Visualization (TV button in the top bar): replaces the code editor with a piano roll. On the playhead, each sounding note gets a dot, its ratio to the tonic on the left and the ratio to the next note on the right. Ratios that are too complex are red. Each note has a thin tail while it is still ringing. The box next to the close button sets how many beats each note is shown for, counted from its start; it may be longer than the rendered sound (empty means until the note decays to 1/4 of its loudness). Click or drag the roll to seek; the progress bar in the top bar still works. Space plays and pauses, Esc goes back to the code.
- Folders: folders can be nested. Drag a score or folder onto a folder with the mouse, or right-click (long press on touch screens) and choose "Move to". Deleting a folder keeps its scores and moves them up one level. The demo scores are in a read-only Examples folder.
- Export: WAV, MP3 (320 kbps) and microtonal MIDI.

## Scripts

    node scripts/test_quiz.mjs                 # tests for the practice page logic
    node scripts/export_versions.mjs [--wav]   # JI and 12-TET versions of every score, into exports/
    node scripts/analyze_second.mjs            # every 9/8 and 10/9, checked for wolf intervals
    node scripts/analyze_complexity.mjs        # every 9/8 and 10/9, compared by interval complexity
    node scripts/export_patterns.mjs           # A/B audio for the pattern summary, into patterns/audio/

The two analysis scripts write markdown to stdout. Their current output is in `analysis/`. The pattern summary (draft) is in `patterns/`.
