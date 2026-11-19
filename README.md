# Ratio Piano

A just intonation web piano. Scores are JavaScript arrays where every note is a frequency ratio relative to the tonic (5/4, 3/2, 9/8, and so on).

Live site: https://ratio-piano.pages.dev/

## Running locally

    bun install
    npx vite            # dev server
    npx vite build      # single-file build in dist/index.html

## Score format

    let base_freq = 261.63
    let beat_duration = 0.2
    let song = [
      [[1], 1, 5/4, 3/2, [2], 2],   // part 1: [n] sets the length of the following notes in beats
      [[4], [1/2, 3/4]],            // part 2: an array of ratios is a chord, 0 is a rest
    ]

Inside a part, `{ edo: 12 }` rounds the following notes to 12-TET and `{ edo: null }` switches back to just intonation.

## Features

- Practice page (target button in the sidebar).
  - Level 1: the same excerpt is played in just intonation and in 12-TET. Which one is just intonation?
  - Level 2: one note is replaced by candidate ratios that differ by a syntonic comma (for example 9/8 and 10/9). After answering, each candidate lists the ratios it forms with nearby notes that are too complex (the actual ratio p/q in lowest terms with p x q over 300; wolf intervals such as 40/27 are one kind), and which ratio the transcription uses.
  - Keys: 1 to 3 play the options, Enter goes to the next question, Esc closes.
- Visualization (TV button in the top bar): replaces the code editor with a piano roll. On the playhead, each sounding note gets a dot, its ratio to the tonic on the left and the ratio to the next note on the right. Ratios that are too complex are red. Each note has a thin tail while it is still ringing. The box next to the close button sets how many beats each note is shown for, counted from its start; it may be longer than the rendered sound (empty means until the note decays to 1/4 of its loudness). Click or drag the roll to seek; the progress bar in the top bar still works. Space plays and pauses, Esc goes back to the code.
- Folders: folders can be nested. Drag a score or folder onto a folder with the mouse, or right-click (long press on touch screens) and choose "Move to". Deleting a folder keeps its scores and moves them up one level. The demo scores are in a read-only Examples folder.
- Export: WAV, MP3 (320 kbps) and microtonal MIDI.

## Scripts

    node scripts/test_quiz.mjs                 # tests for the practice page logic
    node scripts/export_versions.mjs [--wav]   # JI and 12-TET versions of every score, into exports/
    node scripts/analyze_second.mjs            # every 9/8 and 10/9, checked for wolf intervals
    node scripts/analyze_complexity.mjs        # every 9/8 and 10/9, compared by interval complexity

The two analysis scripts write markdown to stdout. Their current output is in `analysis/`.
