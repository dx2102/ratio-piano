// 练习页出题逻辑的自测：node scripts/test_quiz.mjs
// 检查狼音程和复杂度判断（含提案里 D 小三和弦的例子），再用示例出各种题型，打印出来看看是否合理
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { renderScore, planScore, forceTuning, runUserCode } from '../src/engine.js'
import {
  toFraction, fmtRatio, octaveReduce, wolfBetween, tooComplex, loadPiece, heldTogether, barWindows,
  makeEdo, makeIdentify, makeCommonTone, makeLabel, labelScore, parseRatio, semitoneOf, notesIn, overlapping, cents,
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

// 切片段：小星星每小节 4 拍、每拍 0.5 秒，8 拍就是 4 秒，起点从 0 开始一小节一小节往后挪
{
  const tw = pieces.find((pc) => pc.demo.id === 'twinkle')
  const ws = barWindows(tw, 8)
  assert.deepEqual(ws[0], [0, 4])
  assert.deepEqual(ws[1], [2, 6])
  for (const pc of pieces) console.log(`${pc.demo.id}：${pc.notes.length} 个音，${pc.end.toFixed(1)} 秒，16 拍的片段 ${barWindows(pc, 16).length} 个`)
}
console.log('切片段：通过')

const show = (q) => `${q.piece.demo.id} ${q.clip.map((x) => x.toFixed(1)).join('～')} 秒`

// 纯律 vs N 平均律
for (const edos of [[12], [19, 31]]) {
  const q = makeEdo(pieces, 16, edos, rnd)
  assert.ok(edos.includes(q.edo) && q.options[q.answer].edo == null)
  console.log(`纯律 vs ${q.edo} 平均律：${show(q)}，纯律是 ${'AB'[q.answer]}`)
}

// 辨认题：谜题版就是某一个候选；片段里这一组的音都换了
for (const type of ['second', 'tritone25', 'tritone45', 'seventh']) {
  const q = makeIdentify(pieces, 16, type, rnd)
  if (!q) { console.log(`辨认题 ${type}：示例里出不了`); continue }
  assert.ok(q.answer >= 0 && q.answer < q.options.length)
  console.log(`辨认题 ${type}：${show(q)}，转写写的是 ${q.written.join('，')}，谜题版是 ${q.options[q.answer].label}${q.options[q.answer].aboveG ? '（3/2 上方 ' + q.options[q.answer].aboveG + '）' : ''}，候选 ${q.options.map((o) => o.label).join(' / ')}`)
}

// 属七题只换和 3/2 同时响的四级音（修过的 bug：以前 IV 级和弦里的 4/3 也会被换掉，说明文字就不成立了）
const isClass = (r, c) => Math.abs(cents(octaveReduce(r) / octaveReduce(c))) < 0.5
for (let i = 0; i < 20; i++) {
  const q = makeIdentify(pieces, 16, 'seventh', rnd)
  const alt = planScore(q.options[1].vars) // 27/20 的版本，音符顺序和原曲一样
  const clip = notesIn(q.piece.notes, q.clip)
  q.piece.notes.forEach((n, j) => {
    if (Math.abs(alt[j].ratio - n.ratio) < 1e-12) return
    assert.ok(clip.includes(n), '换掉的音必须在片段里')
    assert.ok(overlapping(clip, n).some((m) => isClass(m.ratio, 3 / 2)), '换掉的音必须和 3/2 同时响')
  })
}
console.log('属七题只换属七和弦里的音：通过')

// 片段要包含开始得早、乐谱时值跨进来的音（修过的 bug：Wet Hands 跨小节线的长音以前被丢掉）
{
  const wh = pieces.find((pc) => pc.demo.id === 'wet_hands')
  const win = barWindows(wh, 16).find((w) => wh.notes.some((n) => n.t0 < w[0] - 1e-3 && n.t0 + n.dur > w[0] + 1e-3))
  assert.ok(win, 'Wet Hands 里应该有跨小节线的长音')
  const r = await renderScore(wh.vars, win)
  assert.equal(r.noteCount, notesIn(wh.notes, win).length)
  assert.ok(r.audio.every(Number.isFinite))
}
console.log('片段包含跨进来的长音：通过')

// 纯律还是平均律：片段很短时也不能只有主音和它的八度（那样两个版本完全一样）
for (let i = 0; i < 30; i++) {
  const q = makeEdo(pieces, 1, [12], rnd)
  if (q) assert.ok(notesIn(q.piece.notes, q.clip).some((n) => !isClass(n.ratio, 1)))
}
console.log('纯律题排除只有主音的片段：通过')

// 标注题：接近 2 的比例取整是主音，要当成比 1 略低的比例，换上去不能高将近一个八度
assert.equal(fmtRatio(parseRatio('35/18')), '35/36')
assert.equal(semitoneOf(parseRatio('35/18')), 0)
assert.equal(fmtRatio(parseRatio('2')), '1')
console.log('标注题的主音格：通过')

// 共同音：两版里只有一版挪了
{
  const q = makeCommonTone(pieces, 16, rnd)
  assert.ok(q && q.options.length === 2)
  console.log(`共同音：${show(q)}，音 ${q.note}（转写 ${q.written.join('，')}），挪 ${fmtRatio(q.comma)}，没挪的是 ${'AB'[q.answer]}`)
}

// 标注题：最简单的不会比转写复杂；填进去的比例取整到 12 平均律要和原来是同一个半音
{
  const q = makeLabel(pieces, 16, rnd)
  assert.ok(q.best.score <= q.originalScore + 1e-9)
  for (const [i, s] of q.slots.entries()) {
    assert.equal(semitoneOf(q.best.choice[i]), s.semitone)
    console.log(`  标注音 ${i + 1}：转写 ${s.written.join('，')}，候选 ${s.candidates.map(fmtRatio).join(' ')}`)
  }
  console.log(`标注题：${show(q)}，转写复杂度 ${q.originalScore.toFixed(1)}，最简单 ${q.best.score.toFixed(1)}（${q.best.choice.map(fmtRatio).join('、')}）`)
  assert.equal(fmtRatio(parseRatio('10/9')), '10/9')
  assert.equal(fmtRatio(parseRatio('20/9')), '10/9')
  assert.equal(parseRatio('abc'), null)
}

// 渲染一道辨认题的片段和聚焦和弦
{
  const q = makeIdentify(pieces, 16, 'second', rnd)
  const a = await renderScore(q.options[0].vars, q.clip)
  const f = await renderScore(q.options[0].focus)
  assert.ok(a.audio.every(Number.isFinite) && f.audio.every(Number.isFinite))
  console.log(`渲染：片段 ${a.seconds.toFixed(1)} 秒，聚焦和弦 ${f.seconds.toFixed(1)} 秒 ${f.noteCount} 个音`)
}
console.log('渲染：通过')
