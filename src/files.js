// 侧边栏的文件树：乐谱和可以嵌套的文件夹，加上一个只读的“示例”文件夹。
// 乐谱的 folder 字段存路径（"巴赫/前奏曲"），空或没有表示在最外层。空文件夹另存在 localStorage 里。
// 乐谱列表缓存在内存里，折叠、拖动、移动都不重新读数据库；整个列表只挂一组事件（事件委托）。
// 操作方式：点击打开或折叠；鼠标拖到文件夹上移进去，拖到空白处移到最外层；右键或手机长按出菜单
import { listProjects, putProject, deleteProject } from './db.js'
import { t } from './i18n.js'

const FOLDERS_KEY = 'ratio-music-folders'
const COLLAPSED_KEY = 'ratio-music-collapsed'
const DEMO_PATH = '\u0000demos' // 示例文件夹在折叠状态里的键，不会和用户的文件夹重名
const LONG_PRESS = 500 // 毫秒
const DRAG_START = 5 // 鼠标移动超过几像素才算拖动

let o = null // initFileTree 传进来的选项
let cache = [] // 所有乐谱
let folders = new Set(JSON.parse(localStorage.getItem(FOLDERS_KEY) || '[]'))
let collapsed = new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '[]'))

const parentOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1)
const join = (a, b) => (a ? a + '/' + b : b)
const inside = (p, dir) => p === dir || p.startsWith(dir + '/')
const cleanName = (s) => s.split('/').map((x) => x.trim()).filter(Boolean).join('/')

function save() {
  localStorage.setItem(FOLDERS_KEY, JSON.stringify([...folders]))
  localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]))
}

// 所有文件夹路径：存下来的空文件夹，加上乐谱所在的文件夹和它们的上级
function allFolders() {
  const s = new Set()
  const add = (p) => { for (; p; p = parentOf(p)) s.add(p) }
  folders.forEach(add)
  for (const p of cache) if (p.folder) add(p.folder)
  return [...s].sort((a, b) => a.localeCompare(b))
}

// ---------- 画列表 ----------

function row(kind, key, depth, html, cls) {
  const li = document.createElement('li')
  li.dataset.kind = kind
  li.dataset.key = key
  li.className = 'pr-3 py-1.5 cursor-pointer border-b border-gray-100 select-none ' + cls
  li.style.paddingLeft = (12 + depth * 16) + 'px'
  li.style.webkitTouchCallout = 'none'
  li.append(...html)
  return li
}
const div = (text, cls) => {
  const d = document.createElement('div')
  d.textContent = text
  d.className = cls
  return d
}

function folderRow(kind, key, name, count, depth) {
  const open = !collapsed.has(key)
  return row(kind, key, depth, [div((open ? '▾ ' : '▸ ') + '📁 ' + name + (count ? ' (' + count + ')' : ''), 'truncate')],
    'bg-gray-50 hover:bg-gray-100')
}

function scoreRow(kind, key, name, time, depth, selected) {
  const html = [div(name, 'truncate')]
  if (time) html.push(div(time, 'text-sm text-gray-500'))
  return row(kind, key, depth, html, selected ? 'bg-gray-200' : 'hover:bg-gray-100')
}

export function render() {
  const cur = o.current()
  const frag = document.createDocumentFragment()
  // 示例文件夹在最上面
  frag.append(folderRow('demofolder', DEMO_PATH, t('Examples'), o.demos.length, 0))
  if (!collapsed.has(DEMO_PATH)) {
    o.demos.forEach((d, i) => frag.append(scoreRow('demo', i, d.name, '', 1, cur.demo === i)))
  }
  // 每个文件夹先列子文件夹，再列乐谱（乐谱按修改时间，新的在前）
  const byFolder = new Map()
  for (const p of cache) {
    const f = p.folder || ''
    if (!byFolder.has(f)) byFolder.set(f, [])
    byFolder.get(f).push(p)
  }
  const fs = allFolders()
  const count = (dir) => cache.filter((p) => p.folder && inside(p.folder, dir)).length
  const walk = (dir, depth) => {
    for (const f of fs) {
      if (parentOf(f) !== dir) continue
      frag.append(folderRow('folder', f, baseOf(f), count(f), depth))
      if (!collapsed.has(f)) walk(f, depth + 1)
    }
    for (const p of byFolder.get(dir) || []) {
      frag.append(scoreRow('score', p.id, p.name, o.fmtAgo(p.mtime), depth, cur.id === p.id))
    }
  }
  walk('', 0)
  o.list.replaceChildren(frag)
}

export async function refresh() {
  cache = await listProjects()
  render()
}

// 当前乐谱所在的文件夹，新建乐谱时用
export function currentFolder() {
  const p = cache.find((x) => x.id === o.current().id)
  return p?.folder || ''
}

// ---------- 移动、改名、删除 ----------

async function moveScore(id, dir) {
  const p = cache.find((x) => x.id === id)
  if (!p || (p.folder || '') === dir) return
  if (dir) p.folder = dir
  else delete p.folder
  await putProject(p) // 不改 mtime：整理文件夹不该打乱“最近修改”的顺序
  render()
}

// 把文件夹 from 改成 to（移动和改名都是这个），里面的乐谱和子文件夹跟着走；to 已存在就合并
async function renameFolder(from, to) {
  if (!to || to === from || inside(to, from)) return
  const re = (p) => to + p.slice(from.length)
  folders = new Set([...folders].map((f) => (inside(f, from) ? re(f) : f)))
  folders.add(to)
  collapsed = new Set([...collapsed].map((f) => (inside(f, from) ? re(f) : f)))
  for (const p of cache) {
    if (!p.folder || !inside(p.folder, from)) continue
    p.folder = re(p.folder)
    await putProject(p)
  }
  save()
  render()
}

// 删文件夹不删乐谱：里面的东西都移到上一级
async function removeFolder(path) {
  const up = parentOf(path)
  const re = (p) => join(up, p.slice(path.length + 1))
  folders = new Set([...folders].filter((f) => f !== path).map((f) => (inside(f, path) ? re(f) : f)))
  for (const p of cache) {
    if (!p.folder || !inside(p.folder, path)) continue
    const to = p.folder === path ? up : re(p.folder)
    if (to) p.folder = to
    else delete p.folder
    await putProject(p)
  }
  save()
  render()
}

function newFolder(dir) {
  const name = prompt(t('New folder name (use / for subfolders):'))
  if (!name || !cleanName(name)) return null
  const path = join(dir, cleanName(name))
  folders.add(path)
  collapsed.delete(path)
  if (dir) collapsed.delete(dir)
  save()
  render()
  return path
}

async function moveTo(kind, key, dir) {
  if (kind === 'score') await moveScore(+key, dir)
  else if (kind === 'folder') await renameFolder(key, join(dir, baseOf(key)))
}

// ---------- 右键 / 长按菜单 ----------

function menuItem(text, fn, cls = '') {
  const d = div(text, 'px-4 py-1.5 hover:bg-gray-100 cursor-pointer whitespace-nowrap ' + cls)
  d.onclick = () => { hideMenu(); fn() }
  return d
}

function showMenu(x, y, items) {
  const m = o.menu
  m.replaceChildren(...items)
  m.style.maxHeight = '70vh'
  m.style.overflowY = 'auto'
  m.classList.remove('hidden')
  m.style.left = Math.max(4, Math.min(x, window.innerWidth - m.offsetWidth - 4)) + 'px'
  m.style.top = Math.max(4, Math.min(y, window.innerHeight - m.offsetHeight - 4)) + 'px'
}
function hideMenu() {
  o.menu.classList.add('hidden')
}

// “移到…”：列出所有能去的文件夹（不能移进自己或自己的子文件夹）
function moveMenu(x, y, kind, key) {
  const here = kind === 'score' ? (cache.find((p) => p.id === +key)?.folder || '') : parentOf(key)
  const ok = (f) => f !== here && !(kind === 'folder' && inside(f, key))
  const items = [div(t('Move to:'), 'px-4 py-1 text-sm text-gray-500')]
  if (here !== '') items.push(menuItem('⬆ ' + t('Top level'), () => moveTo(kind, key, '')))
  for (const f of allFolders()) {
    if (!ok(f)) continue
    const it = menuItem('📁 ' + baseOf(f), () => moveTo(kind, key, f))
    it.style.paddingLeft = (16 + (f.split('/').length - 1) * 16) + 'px'
    items.push(it)
  }
  items.push(menuItem('＋ ' + t('New folder…'), () => {
    const f = newFolder(kind === 'folder' ? parentOf(key) : '')
    if (f && ok(f)) moveTo(kind, key, f)
  }))
  showMenu(x, y, items)
}

function openMenu(x, y, li) {
  const kind = li?.dataset.kind
  const key = li?.dataset.key
  if (kind === 'score') {
    const p = cache.find((q) => q.id === +key)
    showMenu(x, y, [
      menuItem(t('Rename'), async () => {
        const name = prompt(t('New name:'), p.name)
        if (!name || name === p.name) return
        p.name = name
        p.mtime = Date.now()
        await putProject(p)
        await refresh()
      }),
      menuItem(t('Move to…'), () => moveMenu(x, y, kind, key)),
      menuItem(t('Delete'), async () => {
        if (!confirm(t('Delete "{name}"?', { name: p.name }))) return
        await deleteProject(p.id)
        await o.onDeleted(p.id)
        await refresh()
      }, 'text-red-600'),
    ])
  } else if (kind === 'folder') {
    showMenu(x, y, [
      menuItem(t('New subfolder…'), () => newFolder(key)),
      menuItem(t('Rename'), () => {
        const name = prompt(t('New name:'), baseOf(key))
        if (name && cleanName(name)) renameFolder(key, join(parentOf(key), cleanName(name)))
      }),
      menuItem(t('Move to…'), () => moveMenu(x, y, kind, key)),
      menuItem(t('Delete folder (keep scores)'), () => removeFolder(key), 'text-red-600'),
    ])
  } else if (!kind) {
    showMenu(x, y, [menuItem(t('New folder…'), () => newFolder(''))])
  }
}

// ---------- 指针事件：点击、拖动、长按 ----------

let press = null // { li, x, y, type, timer, long, drag, ghost, target }

function dropTarget(x, y) {
  const li = document.elementFromPoint(x, y)?.closest('#' + o.list.id + ' li')
  if (!li) return o.list.contains(document.elementFromPoint(x, y)) ? { dir: '', li: null } : null
  if (li.dataset.kind === 'folder') return { dir: li.dataset.key, li }
  if (li.dataset.kind === 'score') return { dir: cache.find((p) => p.id === +li.dataset.key)?.folder || '', li }
  return null // 示例文件夹不能放东西进去
}

function onDown(e) {
  const li = e.target.closest('li')
  if (e.button !== 0 || !li) return
  press = { li, x: e.clientX, y: e.clientY, type: e.pointerType, long: false, drag: false }
  if (e.pointerType !== 'mouse') {
    press.timer = setTimeout(() => {
      press.long = true
      openMenu(press.x, press.y, li)
    }, LONG_PRESS)
  }
}

function onMove(e) {
  if (!press) return
  const dist = Math.hypot(e.clientX - press.x, e.clientY - press.y)
  if (press.type !== 'mouse') {
    if (dist > 10) clearTimeout(press.timer) // 手指在滚动，不算长按
    return
  }
  const kind = press.li.dataset.kind
  if (!press.drag && dist > DRAG_START && (kind === 'score' || kind === 'folder')) {
    press.drag = true
    press.ghost = div(press.li.firstChild.textContent.slice(0, 40), // 只取乐谱名那一行，不带下面的修改时间
      'fixed z-50 pointer-events-none px-2 py-1 bg-white border border-gray-500 rounded-lg shadow text-sm')
    document.body.append(press.ghost)
    press.li.style.opacity = '0.4'
  }
  if (!press.drag) return
  press.ghost.style.left = e.clientX + 12 + 'px'
  press.ghost.style.top = e.clientY + 8 + 'px'
  const tg = dropTarget(e.clientX, e.clientY)
  const hl = tg?.dir ? o.list.querySelector(`li[data-kind="folder"][data-key="${CSS.escape(tg.dir)}"]`) : null
  if (press.hl !== hl) {
    press.hl?.classList.remove('outline', 'outline-2', 'outline-black')
    hl?.classList.add('outline', 'outline-2', 'outline-black')
    press.hl = hl
  }
  press.target = tg
}

async function onUp() {
  if (!press) return
  const p = press
  press = null
  clearTimeout(p.timer)
  p.hl?.classList.remove('outline', 'outline-2', 'outline-black')
  if (p.drag) {
    p.ghost.remove()
    p.li.style.opacity = ''
    if (p.target) await moveTo(p.li.dataset.kind, p.li.dataset.key, p.target.dir)
    return
  }
  if (p.long) return
  const { kind, key } = p.li.dataset
  if (kind === 'score') o.openProject(+key)
  else if (kind === 'demo') o.openDemo(+key)
  else {
    if (collapsed.has(key)) collapsed.delete(key)
    else collapsed.add(key)
    save()
    render()
  }
}

function onCancel() {
  if (!press) return
  clearTimeout(press.timer)
  press.ghost?.remove()
  press.li.style.opacity = ''
  press = null
}

// opts: { list, menu, demos, current: () => ({ id, demo }), openProject, openDemo, onDeleted, fmtAgo }
export function initFileTree(opts) {
  o = opts
  o.list.addEventListener('pointerdown', onDown)
  document.addEventListener('pointermove', onMove)
  document.addEventListener('pointerup', onUp)
  document.addEventListener('pointercancel', onCancel)
  o.list.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    if (press?.type && press.type !== 'mouse') return // 触屏长按自己处理（iOS 不发 contextmenu）
    openMenu(e.clientX, e.clientY, e.target.closest('li'))
  })
  document.addEventListener('pointerdown', (e) => { if (!o.menu.contains(e.target)) hideMenu() })
  return { refresh, render, currentFolder, newFolder: () => newFolder('') }
}
