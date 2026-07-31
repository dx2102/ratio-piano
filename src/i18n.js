const EN = {
  '有理数琴': 'Ratio Piano',
  '↻ 渲染': '↻ Render',
  '乐谱列表': 'My scores',
  '示例乐谱': 'Demo scores',
  '设置': 'Settings',
  '新建乐谱': 'New score',
  '收起/展开侧边栏': 'Toggle sidebar',
  '波形柱子': 'Waveform bars',
  '峰值（最大最小）': 'Peak (min/max)',
  '响度（均方根）': 'Loudness (RMS)',
  '悬停播放条时自动渲染': 'Auto-render when hovering the top bar',
  '语言': 'Language',
  '自动': 'Auto',
  '重命名': 'Rename',
  '删除': 'Delete',
  '刚刚': 'just now',
  '{n} 分钟前': '{n} min ago',
  '{n} 小时前': '{n} h ago',
  '{n} 天前': '{n} d ago',
  '未命名乐谱': 'Untitled',
  '小星星': 'Twinkle Twinkle Little Star',
  '巴赫 C 小调前奏曲（纯律）': 'Bach Prelude in C minor (just intonation)',
  '巴赫 C 大调前奏曲（纯律）': 'Bach Prelude in C major (just intonation)',
  '删除「{name}」？': 'Delete "{name}"?',
  '新名字：': 'New name:',
  '第 {n} 行：': 'Line {n}: ',
  '语法错误 ': 'syntax error ',
  'song 的第 {n} 个声部不是数组': 'part {n} of song is not an array',
  '第 {p} 声部第 {i} 项': 'part {p}, item {i}',
  '的时值标记是 {v}，检查一下附近是不是漏了逗号': ': its duration marker is {v}, check for a missing comma nearby',
  ' 是 {v}，检查一下附近是不是漏了逗号': ' is {v}, check for a missing comma nearby',
  ' 不是数字或数组': ' is not a number or an array',
  ' 包含 {v}，检查一下附近是不是漏了逗号': ' contains {v}, check for a missing comma nearby',
  ' 是负数': ' is negative',
  '：频率 {f} Hz 超过上限 3520 Hz': ': frequency {f} Hz exceeds the 3520 Hz limit',
  '需要定义 song = [[...], ...]（每个内层数组是一个声部）': 'Define song = [[...], ...] (each inner array is one part)',
}

let lang = 'zh'

export function initLang(pref) {
  if (pref === 'zh' || pref === 'en') lang = pref
  else lang = ((typeof navigator != 'undefined' && navigator.language) || 'zh').startsWith('zh') ? 'zh' : 'en'
  return lang
}

export function getLang() {
  return lang
}

export function t(text, args) {
  let s = lang === 'en' ? (EN[text] ?? text) : text
  if (args) for (const k in args) s = s.split('{' + k + '}').join(args[k])
  return s
}
