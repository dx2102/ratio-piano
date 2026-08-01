const ZH = {
  'Ratio Piano': '有理数琴',
  '↻ Render': '↻ 渲染',
  'My scores': '乐谱列表',
  'Demo scores': '示例乐谱',
  'Settings': '设置',
  'New score': '新建乐谱',
  'Toggle sidebar': '收起/展开侧边栏',
  'Progress bar': '进度条显示',
  'Piano roll': '钢琴卷帘',
  'Peak (min/max)': '峰值（最大最小）',
  'Loudness (RMS)': '响度（均方根）',
  'Auto-render when hovering the top bar': '悬停播放条时自动渲染',
  'Export': '导出',
  'Language': '语言',
  'Auto': '自动',
  'Rename': '重命名',
  'Delete': '删除',
  'just now': '刚刚',
  '{n} min ago': '{n} 分钟前',
  '{n} h ago': '{n} 小时前',
  '{n} d ago': '{n} 天前',
  'Untitled': '未命名乐谱',
  'Twinkle Twinkle Little Star': '小星星',
  'Bach Prelude in C minor (just intonation)': '巴赫 C 小调前奏曲（纯律）',
  'Bach Prelude in C major (just intonation)': '巴赫 C 大调前奏曲（纯律）',
  'Delete "{name}"?': '删除「{name}」？',
  'New name:': '新名字：',
  'Line {n}: ': '第 {n} 行：',
  'syntax error ': '语法错误 ',
  'part {n} of song is not an array': 'song 的第 {n} 个声部不是数组',
  'part {p}, item {i}': '第 {p} 声部第 {i} 项',
  ': its duration marker is {v}, check for a missing comma nearby': '的时值标记是 {v}，检查一下附近是不是漏了逗号',
  ' is {v}, check for a missing comma nearby': ' 是 {v}，检查一下附近是不是漏了逗号',
  ' is not a number or an array': ' 不是数字或数组',
  ' contains {v}, check for a missing comma nearby': ' 包含 {v}，检查一下附近是不是漏了逗号',
  ' is negative': ' 是负数',
  ': frequency {f} Hz exceeds the 3520 Hz limit': '：频率 {f} Hz 超过上限 3520 Hz',
  'Define song = [[...], ...] (each inner array is one part)': '需要定义 song = [[...], ...]（每个内层数组是一个声部）',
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
  let s = lang === 'zh' ? (ZH[text] ?? text) : text
  if (args) for (const k in args) s = s.split('{' + k + '}').join(args[k])
  return s
}
