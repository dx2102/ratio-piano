// 找出每首曲子里二级音（移到一个八度里是 9/8 或 10/9 的音）在哪些地方，按狼音程看哪种写法更干净。
// 用法：node scripts/analyze_second.mjs > analysis/second-degree.md
// 只看狼音程（quiz.js 的 wolvesFor）：“同按”是乐谱时值重叠，“余音”是前面的音还剩 1/4 以上响度，结论只按同按分类。
// 同时比较比例简单程度的更完整的分析见 analyze_complexity.mjs。
// 行号来自 songLocations，只在乐谱里没有律制切换标记时准确（现有的曲子都没有）
import { readFileSync, readdirSync } from 'node:fs'
import { songLocations } from '../src/engine.js'
import { loadPiece, wolvesFor, overlapping, heldTogether, octaveReduce, cents, fmtRatio } from '../src/quiz.js'

const NINE = 9 / 8
const TEN = 10 / 9
const dir = new URL('../src/scores/', import.meta.url)
const files = readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'twinkle_template.js')

const same = (a, b) => Math.abs(cents(a / b)) < 0.5
const held = (ws) => ws.filter((w) => w.held)
const fmtW = (ws) => ws.map((w) => `${fmtRatio(w.with)} 成 ${fmtRatio(w.interval)}`).join('，') || '无'

const rows = []
for (const f of files) {
  const code = readFileSync(new URL(f, dir), 'utf8')
  const pc = loadPiece({ id: f.slice(0, -3), code })
  const locs = songLocations(code)
  const lineOf = (n) => {
    const r = locs?.[n.part]?.[n.item]
    return r ? code.slice(0, r[0]).split('\n').length : '?'
  }
  for (const n of pc.notes) {
    const r = octaveReduce(n.ratio)
    if (!same(r, NINE) && !same(r, TEN)) continue
    const oct = n.ratio / r
    const w9 = wolvesFor(pc.notes, n, NINE * oct)
    const w10 = wolvesFor(pc.notes, n, TEN * oct)
    const h9 = held(w9).length
    const h10 = held(w10).length
    let verdict
    if (h9 && !h10) verdict = w10.length ? '10/9 好（10/9 只和余音有狼）' : '10/9 好（10/9 完全没有狼）'
    else if (h10 && !h9) verdict = w9.length ? '9/8 好（9/8 只和余音有狼）' : '9/8 好（9/8 完全没有狼）'
    else if (!h9 && !h10) verdict = '同按上分不出'
    else verdict = '两种都和同按的音有狼'
    const heldWith = overlapping(pc.notes, n)
      .filter((m) => heldTogether(m, n))
      .map((m) => fmtRatio(m.ratio))
    rows.push({
      piece: pc.demo.id, line: lineOf(n), t: n.t0, part: n.part + 1,
      chose: same(r, NINE) ? '9/8' : '10/9', written: fmtRatio(n.ratio),
      verdict, held: [...new Set(heldWith)].join(' '),
      w9: fmtW(w9.filter((w) => w.held)), w10: fmtW(w10.filter((w) => w.held)),
      r9: fmtW(w9.filter((w) => !w.held)), r10: fmtW(w10.filter((w) => !w.held)),
    })
  }
}

// 统计表：每首曲子 × 结论 × 转写里实际选的
console.log('# 二级音 9/8 和 10/9：按狼音程看哪里该用哪个\n')
console.log('由 scripts/analyze_second.mjs 生成。“同按”指乐谱时值重叠的音，“余音”指前面的音还剩 1/4 以上响度。只看 5-limit 的狼音程（和纯音程差一个音差左右）。\n')
const verdicts = [...new Set(rows.map((r) => r.verdict))].sort()
console.log('| 曲子 | 结论 | 选了 9/8 | 选了 10/9 |')
console.log('|---|---|---|---|')
for (const p of [...new Set(rows.map((r) => r.piece))]) {
  for (const v of verdicts) {
    const rs = rows.filter((r) => r.piece === p && r.verdict === v)
    if (!rs.length) continue
    console.log(`| ${p} | ${v} | ${rs.filter((r) => r.chose === '9/8').length} | ${rs.filter((r) => r.chose === '10/9').length} |`)
  }
}

// 明细：同一首曲子里同一行、同一结论、同一种选择的合并成一条
for (const v of verdicts.filter((v) => v !== '同按上分不出')) {
  console.log(`\n## ${v}\n`)
  console.log('| 曲子 | 行 | 时间 | 声部 | 原文 | 同按的音 | 9/8 的狼（同按） | 10/9 的狼（同按） | 9/8 的狼（余音） | 10/9 的狼（余音） |')
  console.log('|---|---|---|---|---|---|---|---|---|---|')
  const seen = new Set()
  for (const r of rows.filter((r) => r.verdict === v)) {
    const key = [r.piece, r.line, r.part, r.written, r.held].join('|')
    if (seen.has(key)) continue
    seen.add(key)
    const mark = (r.chose === '9/8') === v.startsWith('10/9') ? ' ⚠️' : ''
    console.log(`| ${r.piece} | ${r.line} | ${r.t.toFixed(1)}s | ${r.part} | ${r.written}${mark} | ${r.held} | ${r.w9} | ${r.w10} | ${r.r9} | ${r.r10} |`)
  }
}
console.log('\n⚠️ 表示转写里选的和按狼音程看更好的那个相反。')
