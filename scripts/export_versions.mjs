// 把 src/scores/ 里的每首曲子各导出一个纯律版和一个 12 平均律版 WAV，放进 exports/，用来做 A/B 对比。
// 用法：node scripts/export_versions.mjs [曲子名...]   不给名字就导出全部（twinkle_template 除外）
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { runUserCode, renderScore, forceTuning } from '../src/engine.js'
import { encodeWav } from '../src/export.js'

const dir = new URL('../src/scores/', import.meta.url)
const out = new URL('../exports/', import.meta.url)
mkdirSync(out, { recursive: true })

const want = process.argv.slice(2)
const names = readdirSync(dir)
  .filter((f) => f.endsWith('.js') && f !== 'twinkle_template.js')
  .map((f) => f.slice(0, -3))
  .filter((n) => !want.length || want.includes(n))

for (const name of names) {
  const vars = runUserCode(readFileSync(new URL(name + '.js', dir), 'utf8'))
  for (const [tag, edo] of [['ji', null], ['12tet', 12]]) {
    const t0 = performance.now()
    const r = await renderScore(forceTuning(vars, edo))
    const file = new URL(`${name}-${tag}.wav`, out)
    writeFileSync(file, Buffer.from(await encodeWav(r.audio).arrayBuffer()))
    console.log(`${name}-${tag}.wav  ${r.seconds.toFixed(1)} 秒，${r.noteCount} 个音，渲染 ${((performance.now() - t0) / 1000).toFixed(1)} 秒`)
  }
}
