// 练习页：盖在编辑器上面的一层全屏界面。出题和判分在 quiz.js，这里只管界面和放音
import { renderScore, SR } from './engine.js'
import { DEMOS } from './demos.js'
import { loadPiece, makeLevel1, makeLevel2, fmtRatio, COMPLEX_LIMIT } from './quiz.js'
import { t } from './i18n.js'

const BTN = 'px-3 py-1 shrink-0 whitespace-nowrap border border-gray-500 rounded-lg hover:bg-black hover:text-white disabled:opacity-30'
const FADE = 0.01

let root = null
let pieces = null
let level = 1
let q = null
let audios = []
let gain = 1
let chosen = null
let busy = false
let again = false // 渲染途中切换了级别，渲染完要按新级别重新出题
const score = { 1: [0, 0], 2: [0, 0] }

let ctx = null
let playing = null // { src, g, i, t0, dur }

const el = (tag, cls, text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}
const button = (text, fn, cls = BTN) => {
  const b = el('button', cls, text)
  b.onclick = fn
  return b
}
const fmtSec = (s) => s.toFixed(1) + 's'

function stop() {
  if (!playing) return
  const { src, g } = playing
  const now = ctx.currentTime
  g.gain.cancelScheduledValues(now)
  g.gain.setValueAtTime(g.gain.value, now)
  g.gain.linearRampToValueAtTime(0, now + FADE)
  src.stop(now + FADE + 0.01)
  playing = null
}

// 同一道题的几个版本用同一个音量系数，免得响度差别泄露答案
function play(i) {
  stop()
  if (!ctx) ctx = new AudioContext()
  if (ctx.state === 'suspended') ctx.resume()
  const a = audios[i]
  const buf = new AudioBuffer({ length: a.length, sampleRate: SR, numberOfChannels: 1 })
  const ch = buf.getChannelData(0)
  for (let k = 0; k < a.length; k++) ch[k] = a[k] * gain
  const src = ctx.createBufferSource()
  src.buffer = buf
  const g = ctx.createGain()
  src.connect(g).connect(ctx.destination)
  const now = ctx.currentTime
  g.gain.setValueAtTime(0, now)
  g.gain.linearRampToValueAtTime(1, now + FADE)
  src.start(now)
  const me = { src, g, i, t0: now, dur: buf.duration }
  src.onended = () => { if (playing === me) playing = null }
  playing = me
}

async function next() {
  if (busy) return
  busy = true
  stop()
  chosen = null
  q = null
  draw(t('Rendering…'))
  try {
    if (!pieces) pieces = DEMOS.map(loadPiece)
    // 全部渲染完才换上新题，免得渲染途中按数字键放出半截
    const nq = level === 1 ? makeLevel1(pieces) : makeLevel2(pieces)
    if (!nq) throw new Error(t('No question can be made from the demo scores.'))
    const out = []
    for (const o of nq.options) out.push((await renderScore(level === 1 ? o : o.vars, nq.clip)).audio)
    let peak = 0
    for (const a of out) for (let k = 0; k < a.length; k++) peak = Math.max(peak, Math.abs(a[k]))
    if (nq.level !== level) return // 渲染途中切换了级别，这道题作废，finally 里会重新出题
    gain = peak > 0 ? 0.9 / peak : 0
    audios = out
    q = nq
    draw()
  } catch (e) {
    q = null
    draw(String(e.message || e))
  } finally {
    busy = false
    if (again) {
      again = false
      next()
    }
  }
}

// 第二级判对错：看候选和附近的音有没有太复杂的比例（quiz.js 的 tooComplex，狼音程是其中一种）。
// 目标音有同时按着的音时只看和它们的比例，和余音的只作参考；没有同按的音（一个声部的分解和弦）时看余音。
// 几个候选在这点上没区别时不计分
function graded(o) {
  return q.byHeld ? o.issues.filter((c) => c.held) : o.issues
}
function level2Gradable() {
  const clean = q.options.map((o) => graded(o).length === 0)
  return clean.some((c) => c) && clean.some((c) => !c)
}

function answer(i) {
  if (chosen != null) return
  chosen = i
  const s = score[level]
  if (level === 1) {
    s[1]++
    if (i === q.answer) s[0]++
  } else if (level2Gradable()) {
    s[1]++
    if (graded(q.options[i]).length === 0) s[0]++
  }
  draw()
}

// “和 5/3 成 40/27（比 3/2 窄 21.5 音分）”：括号只在它离某个纯音程很近（狼音程）时出现
function issueText(c) {
  let s = t('with {a}: {iv}', { a: fmtRatio(c.with), iv: fmtRatio(c.interval) })
  if (c.wolf) {
    s += t(' ({c} cents {dir} than {p})', {
      c: Math.abs(c.wolf.off).toFixed(1), dir: c.wolf.off < 0 ? t('narrower') : t('wider'), p: fmtRatio(c.wolf.pure),
    })
  }
  return s
}

function drawLevel1(box) {
  box.append(el('p', 'mb-3', t('The same excerpt is played twice: once in just intonation, once rounded to 12-TET. Which one is just intonation?')))
  const row = el('div', 'flex gap-2 mb-3')
  row.append(button(t('▶ A'), () => play(0)), button(t('▶ B'), () => play(1)))
  box.append(row)
  const row2 = el('div', 'flex gap-2 mb-3')
  for (const i of [0, 1]) {
    const b = button(t('{x} is just intonation', { x: 'AB'[i] }), () => answer(i))
    b.disabled = chosen != null
    row2.append(b)
  }
  box.append(row2)
  if (chosen != null) {
    const ok = chosen === q.answer
    box.append(el('p', ok ? 'text-green-700 font-bold' : 'text-red-600 font-bold',
      (ok ? '✓ ' : '✗ ') + t('Just intonation was {x}.', { x: 'AB'[q.answer] })))
  }
}

function drawLevel2(box) {
  const tg = q.target
  box.append(el('p', 'mb-1', t('Listen to the note in part {p} at {s} (red mark below). Which ratio belongs there?', {
    p: tg.part + 1, s: fmtSec(q.targetAt),
  })))
  box.append(el('p', 'mb-3 text-sm text-gray-500', t('Ratios are relative to the tonic and moved into one octave. Every candidate is played in the same excerpt; only that one note changes.')))
  box.append(el('p', 'mb-3 text-sm text-gray-500', t('After you choose, each candidate shows the ratios it forms with nearby notes that are too complex: written as p/q in lowest terms, p × q is over {k}. Wolf intervals such as 40/27 are one kind of these.', { k: COMPLEX_LIMIT })))
  const graded = level2Gradable()
  for (let i = 0; i < q.options.length; i++) {
    const o = q.options[i]
    const row = el('div', 'flex items-start gap-2 mb-2')
    row.append(button('▶ ' + o.label, () => play(i), BTN + ' w-24 shrink-0 font-mono'))
    const pickBtn = button(t('Choose'), () => answer(i))
    pickBtn.disabled = chosen != null
    row.append(pickBtn)
    if (chosen != null) {
      const info = el('div', 'text-sm leading-6')
      const bad = graded(o)
      const ring = q.byHeld ? o.issues.filter((c) => !c.held) : []
      const badText = q.byHeld ? t('Too complex with a note held at the same time: ') : t('Too complex with a note still ringing: ')
      const goodText = q.byHeld ? t('No complex ratio with the notes held at the same time') : t('No complex ratio with the notes still ringing')
      info.append(el('div', bad.length ? 'text-red-600' : 'text-green-700',
        bad.length ? '✗ ' + badText + bad.map(issueText).join('; ') : '✓ ' + goodText))
      if (ring.length) {
        info.append(el('div', 'text-gray-500', t('With notes still ringing (reference only): ') + ring.map(issueText).join('; ')))
      }
      const tags = []
      if (i === chosen) tags.push(t('your choice'))
      if (o.original) tags.push(t('chosen in my transcription'))
      if (tags.length) info.append(el('div', 'font-bold', '← ' + tags.join(', ')))
      row.append(info)
    }
    box.append(row)
  }
  if (chosen != null && !graded) {
    box.append(el('p', 'text-sm text-gray-500', t('The candidates do not differ in complex ratios, so this question is not scored.')))
  }
}

// 进度条：灰底、黑色播放头；第二级在目标音的位置画一条红线
let bar = null
let head = null
function drawBar(box) {
  const len = audios[0] ? audios[0].length / SR : 1
  bar = el('div', 'relative h-3 bg-gray-100 border border-gray-300 rounded mb-4')
  if (level === 2) {
    const m = el('div', 'absolute top-0 bottom-0 w-0.5 bg-red-600')
    m.style.left = (q.targetAt / len * 100) + '%'
    bar.append(m)
  }
  head = el('div', 'absolute top-0 bottom-0 w-0.5 bg-black')
  head.style.display = 'none'
  bar.append(head)
  box.append(bar)
}
function barLoop() {
  if (root && root.style.display !== 'none' && head) {
    if (playing) {
      const p = Math.min(1, (ctx.currentTime - playing.t0) / playing.dur)
      head.style.display = ''
      head.style.left = (p * 100) + '%'
    } else head.style.display = 'none'
  }
  requestAnimationFrame(barLoop)
}

function draw(msg) {
  root.innerHTML = ''
  const top = el('div', 'flex items-center gap-2 px-3 h-11 border-b border-gray-200 shrink-0')
  top.append(el('div', 'font-bold mr-2', t('Practice')))
  for (const lv of [1, 2]) {
    const b = button(t('Level {n}', { n: lv }), () => {
      if (level === lv) return
      level = lv
      if (busy) again = true
      else next()
    },
      BTN + (lv === level ? ' bg-black text-white' : ''))
    top.append(b)
  }
  const [r, n] = score[level]
  top.append(el('span', 'ml-3 text-gray-600 tabular-nums', t('Score {r} / {n}', { r, n })))
  top.append(el('span', 'flex-1'))
  top.append(button('✕', close, 'w-8 h-8 rounded-lg hover:bg-gray-200'))
  root.append(top)

  const box = el('div', 'max-w-3xl w-full mx-auto px-4 py-5 overflow-y-auto')
  root.append(box)
  if (msg || !q) {
    box.append(el('p', 'text-gray-500', msg || ''))
    return
  }
  box.append(el('div', 'text-sm text-gray-500 mb-2', q.piece.demo.name + ' · ' + fmtSec(q.clip[0]) + '–' + fmtSec(q.clip[1]) +
    ' · ' + t('keys 1–{n} play, Enter next', { n: audios.length })))
  drawBar(box)
  if (level === 1) drawLevel1(box)
  else drawLevel2(box)
  if (chosen != null) box.append(button(t('Next →'), next, BTN + ' mt-4'))
}

function close() {
  stop()
  root.style.display = 'none'
}

// 快捷键：数字键播放第几个选项，Enter 答完后下一题，Esc 关闭
function onKey(e) {
  if (root.style.display === 'none' || e.ctrlKey || e.metaKey || e.altKey) return
  const n = Number(e.key)
  if (q && Number.isInteger(n) && n >= 1 && n <= audios.length) play(n - 1)
  else if (e.key === 'Enter' && chosen != null) next()
  else if (e.key === 'Escape') close()
  else return
  e.preventDefault()
}

export function initPractice(rootEl) {
  root = rootEl
  root.style.display = 'none'
  document.addEventListener('keydown', onKey)
  barLoop()
  return function open() {
    // 编辑器还有焦点的话，在练习页里按键会悄悄打进下面的乐谱
    document.activeElement?.blur()
    root.style.display = 'flex'
    if (!q && !busy) next()
    else draw()
  }
}
