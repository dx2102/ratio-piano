// Export each piece in src/scores/ as a just intonation version and a 12-TET version into exports/, for A/B comparison.
// Usage: node scripts/export_versions.mjs [--wav] [piece...]   MP3 (320 kbps) by default, --wav for WAV. With no names, exports all of them (except twinkle_template)
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { runUserCode, renderScore, forceTuning } from '../src/engine.js'
import { encodeWav, encodeMp3 } from '../src/export.js'

const dir = new URL('../src/scores/', import.meta.url)
const out = new URL('../exports/', import.meta.url)
mkdirSync(out, { recursive: true })

const args = process.argv.slice(2)
const wav = args.includes('--wav')
const ext = wav ? 'wav' : 'mp3'
const want = args.filter((a) => a !== '--wav')
const names = readdirSync(dir)
  .filter((f) => f.endsWith('.js') && f !== 'twinkle_template.js')
  .map((f) => f.slice(0, -3))
  .filter((n) => !want.length || want.includes(n))

for (const name of names) {
  const vars = runUserCode(readFileSync(new URL(name + '.js', dir), 'utf8'))
  for (const [tag, edo] of [['ji', null], ['12tet', 12]]) {
    const t0 = performance.now()
    const r = await renderScore(forceTuning(vars, edo))
    const blob = wav ? encodeWav(r.audio) : await encodeMp3(r.audio)
    writeFileSync(new URL(`${name}-${tag}.${ext}`, out), Buffer.from(await blob.arrayBuffer()))
    console.log(`${name}-${tag}.${ext}  ${r.seconds.toFixed(1)} s, ${r.noteCount} notes, render and encode ${((performance.now() - t0) / 1000).toFixed(1)} s`)
  }
}
