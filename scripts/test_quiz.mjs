// 练习页出题逻辑的自测：node scripts/test_quiz.mjs
// 检查狼音程判断（含提案里 D 小三和弦的例子），再从每首示例各出几道题，打印出来看看是否合理
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { renderScore, planScore, forceTuning, runUserCode } from '../src/engine.js'
import {
  toFraction, fmtRatio, octaveReduce, wolfBetween, tooComplex, loadPiece, level2Targets, makeLevel1, makeLevel2, heldTogether,
} from '../src/quiz.js'

assert.deepEqual(toFraction(40 / 27), [40, 27])
assert.equal(fmtRatio(9 / 8 / 2), '9/16')
assert.equal(fmtRatio(3), '3')
assert.equal(octaveReduce(0), 0) // 休止符，以前会死循环

// C 大调里 F = 4/3、A = 5/3。D 写成 10/9 时和 A 是纯五度 3/2；写成 9/8 时是 40/27，窄一个音差
assert.equal(wolfBetween(10 / 9, 5 / 3), null)
const w = wolfBetween(9 / 8, 5 / 3)
assert.equal(fmtRatio(w.interval), '40/27')
assert.equal(w.pure, 3 / 2)
assert.ok(Math.abs(w.off + 21.506) < 0.01)
// 两种写法和 F 构成的小三度都没问题：4/3 ÷ 10/9 = 6/5（纯），4/3 ÷ 9/8 = 32/27（比 6/5 窄一个音差，也是狼）
assert.equal(wolfBetween(10 / 9, 4 / 3), null)
assert.equal(fmtRatio(wolfBetween(9 / 8, 4 / 3).interval), '32/27')
// 正常的大三度、小三度、八度不能被当成狼
for (const [a, b] of [[1, 5 / 4], [5 / 4, 3 / 2], [1, 2], [2 / 3, 3 / 2], [9 / 8, 45 / 32]]) {
  assert.equal(wolfBetween(a, b), null, `${fmtRatio(a)} ${fmtRatio(b)}`)
}
console.log('狼音程判断：通过')

// 太复杂的比例（实际比例的 p × q）：常用纯音程都不算，狼音程和三全音 45/32 算；狼音程附带离纯音程多远。
// 隔两个八度的狼四度 27/5 只有 135，不算（已知的例外，见 quiz.js）
for (const x of [3 / 2, 5 / 4, 6 / 5, 9 / 8, 10 / 9, 15 / 8, 16 / 15, 7 / 4, 7 / 5, 2]) assert.equal(tooComplex(1, x), null, fmtRatio(x))
assert.equal(fmtRatio(tooComplex(9 / 8, 5 / 3).interval), '40/27')
assert.equal(tooComplex(9 / 8, 5 / 3).wolf.pure, 3 / 2)
assert.equal(tooComplex(1, 45 / 32).wolf, null)
assert.equal(tooComplex(1, 81 / 80).nd, 6480)
assert.equal(fmtRatio(tooComplex(9 / 16, 5 / 3).interval), '80/27') // 实际比例，不移八度
assert.equal(tooComplex(5 / 9, 3), null)
console.log('复杂比例判断：通过')

// 曲中切换律制：{ edo: 12 } 之后取整，{ edo: null } 切回纯律，只管所在声部；forceTuning 去掉标记
{
  const v = runUserCode('let base_freq = 100\nlet song = [[5/4, {edo: 12}, 5/4, {edo: null}, 5/4], [5/4, 5/4]]')
  const f = planScore(v).map((n) => +n.freq.toFixed(3))
  assert.deepEqual(f, [125, 125.992, 125, 125, 125])
  assert.deepEqual(planScore(forceTuning(v, 12)).map((n) => +n.freq.toFixed(3)), Array(5).fill(125.992))
  assert.deepEqual(planScore(forceTuning(v, null)).map((n) => n.freq), Array(5).fill(125))
  assert.equal(v.song[0].length, 5)
}
console.log('律制切换：通过')

// 音符开头取整到采样点会早一点点：前一个音刚好结束时不能算同按（修过的 bug，塞尔达开头 3/2 和 10/9）
{
  const pc = loadPiece({ id: 't', code: 'let beat_duration = 0.3\nlet song = [[[4], 5/4, [2], 3/2, [4], 10/9], [[12], 1/2]]' })
  const [a, b, c, bass] = pc.notes
  assert.equal(heldTogether(b, c), false)
  assert.equal(heldTogether(a, b), false)
  assert.equal(heldTogether(bass, c), true)
}
console.log('同按判断：通过')

// 固定种子的随机数，出题结果可复现
let seed = 1
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)

const dir = new URL('../src/scores/', import.meta.url)
const pieces = readdirSync(dir)
  .filter((f) => f.endsWith('.js') && f !== 'twinkle_template.js')
  .map((f) => loadPiece({ id: f.slice(0, -3), name: f.slice(0, -3), code: readFileSync(new URL(f, dir), 'utf8') }))

for (const pc of pieces) {
  const ts = level2Targets(pc)
  console.log(`${pc.demo.id}: ${pc.notes.length} 个音，${pc.end.toFixed(1)} 秒，第二级可出题的音 ${ts.length} 个`)
}

const q1 = makeLevel1(pieces, rnd)
const a1 = await renderScore(q1.options[0], q1.clip)
console.log(`第一级：${q1.piece.demo.id} ${q1.clip.map((x) => x.toFixed(2)).join('～')} 秒，纯律是 ${'AB'[q1.answer]}，片段 ${a1.seconds.toFixed(2)} 秒 ${a1.noteCount} 个音`)

for (let i = 0; i < 6; i++) {
  const q = makeLevel2(pieces, rnd)
  const tg = q.target
  console.log(`第二级：${q.piece.demo.id} 第 ${tg.part + 1} 声部第 ${tg.item + 1} 项，原文 ${fmtRatio(tg.ratio)}，片段 ${q.clip.map((x) => x.toFixed(2)).join('～')} 秒，目标音在 ${q.targetAt.toFixed(2)} 秒`)
  for (const o of q.options) {
    const ws = o.issues.map((x) => `${x.held ? '同按' : '余音'} ${fmtRatio(x.with)} 成 ${fmtRatio(x.interval)}（n×d = ${x.nd}${x.wolf ? '，狼' : ''}）`)
    console.log(`    ${o.label}${o.original ? '（转写原文）' : ''}：${ws.length ? '太复杂 ' + ws.join('；') : '没有太复杂的比例'}`)
  }
}
const a2 = await renderScore(makeLevel2(pieces, rnd).options[0].vars, q1.clip)
assert.ok(a2.audio.every(Number.isFinite))
console.log('渲染：通过')
