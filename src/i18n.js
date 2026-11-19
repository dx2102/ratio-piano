const ZH = {
  'Ratio Piano': '有理数琴',
  '↻ Render': '↻ 渲染',
  'My scores': '乐谱列表',
  'Settings': '设置',
  'New score': '新建乐谱',
  'Toggle sidebar': '收起/展开侧边栏',
  'Progress bar': '进度条显示',
  'Piano roll': '钢琴卷帘',
  'Peak (min/max)': '峰值（最大最小）',
  'Loudness (RMS)': '响度（均方根）',
  'Auto-render when hovering the top bar': '悬停播放条时自动渲染',
  'Loop playback': '循环播放',
  'Export': '导出',
  'Envelope': '包络',
  'Envelope of a 1-beat note, updated on each render': '以 1 拍时值的音符为例，每次渲染后更新',
  'MIDI (pitch bend)': 'MIDI（弯音）',
  'One channel per pitch plus bend, best compatibility': '每个音高一个通道加弯音，兼容性最好',
  'MIDI (MPE)': 'MIDI（MPE）',
  'Same as pitch bend, plus an MPE zone declaration': '同弯音方案，另加 MPE 区域声明',
  'MIDI (MTS)': 'MIDI（MTS 调音表）',
  'SysEx real-time tuning, needs an MTS-aware synth': 'SysEx 实时调音，需要支持 MTS 的合成器',
  'MIDI (12edo)': 'MIDI（12 平均律）',
  'Rounded to 12 equal temperament, lossy': '取整到 12 平均律，纯律信息有损',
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
  "Zelda's Lullaby (just intonation)": '塞尔达摇篮曲（纯律）',
  'Minecraft: Wet Hands (just intonation)': '我的世界 Wet Hands（纯律）',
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
  'Practice': '练习',
  'Too complex with a note held at the same time: ': '和同时按着的音的比例太复杂：',
  'Too complex with a note still ringing: ': '和还在响的音的比例太复杂：',
  'No complex ratio with the notes held at the same time': '和同时按着的音没有太复杂的比例',
  'No complex ratio with the notes still ringing': '和还在响的音没有太复杂的比例',
  'with {a}: {iv}': '和 {a} 成 {iv}',
  ' ({c} cents {dir} than {p})': '（比 {p} {dir} {c} 音分）',
  'The candidates do not differ in complex ratios, so this question is not scored.': '几个候选在“太复杂的比例”上没有区别，这题不计分。',
  'After you choose, each candidate shows the ratios it forms with nearby notes that are too complex: moved into one octave as n/d, n × d is over {k}. Wolf intervals such as 40/27 are one kind of these.':
    '选完后，每个候选会列出它和附近的音构成的太复杂的比例：移到一个八度里写成最简分数 n/d，n × d 超过 {k}。40/27 这样的狼音程是其中一种。',
  'Examples': '示例',
  'New folder': '新建文件夹',
  'New folder…': '新建文件夹…',
  'New folder name:': '新文件夹的名字（可以用 / 建多层）：',
  'New subfolder…': '新建子文件夹…',
  'Move to…': '移到…',
  'Move to:': '移到：',
  'Top level': '最外层',
  'Delete folder (keep scores)': '删除文件夹（乐谱留下）',
  'No question can be made from the demo scores.': '示例乐谱里出不了这一级的题。',
  'keys 1–{n} play, Enter next': '数字键 1–{n} 播放，Enter 下一题',
  'Visualization': '可视化',
  'Back to code (Esc)': '回到代码（Esc）',
  'Shown for': '显示长度',
  'beats': '拍',
  'auto': '自动',
  'How long each note is shown, counted from its start. Leave empty for automatic: until the note decays to 1/4 of its loudness': '每个音从开头算起一共显示多少拍，比乐谱时值短时按乐谱时值。留空表示自动：响到音量降到开头的 1/4 为止',
  'Rendering…': '渲染中…',
  'Level {n}': '第 {n} 级',
  'Score {r} / {n}': '得分 {r} / {n}',
  'Next →': '下一题 →',
  '▶ A': '▶ A',
  '▶ B': '▶ B',
  'The same excerpt is played twice: once in just intonation, once rounded to 12-TET. Which one is just intonation?':
    '同一段分别用纯律和 12 平均律播放，哪个是纯律？',
  '{x} is just intonation': '{x} 是纯律',
  'Just intonation was {x}.': '纯律是 {x}。',
  'Listen to the note in part {p} at {s} (red mark below). Which ratio belongs there?':
    '听第 {p} 声部在 {s} 处的那个音（下面红线的位置），这里应该填哪个比例？',
  'Ratios are relative to the tonic and moved into one octave. Every candidate is played in the same excerpt; only that one note changes.':
    '比例相对主音，并移到同一个八度里。每个候选都在同一个片段里播放，只有这一个音不同。',
  'Choose': '选这个',
  'With notes still ringing (reference only): ': '和还在响的余音（仅供参考）：',
  'narrower': '窄',
  'wider': '宽',
  'your choice': '你的选择',
  'chosen in my transcription': '转写里选的',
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
