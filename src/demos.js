import { t } from './i18n.js'
import bachCMinor from './scores/bach_cminor.js?raw'
import bachCMajor from './scores/bach_cmajor.js?raw'
import twinkle from './scores/twinkle.js?raw'
import zeldaLullaby from './scores/zelda_lullaby.js?raw'
import wetHands from './scores/wet_hands.js?raw'
import cerebrawl from './scores/cerebrawl.js?raw'

// 示例乐谱，📚 页签和练习页共用。id 不随界面语言变，练习页用它当键。
// name 用 getter 现翻译：模块导入早于 main.js 里的 initLang，导入时就翻译会永远是默认语言
const demo = (id, key, code) => ({ id, code, get name() { return t(key) } })

export const DEMOS = [
  demo('twinkle', 'Twinkle Twinkle Little Star', twinkle),
  demo('bach_cminor', 'Bach Prelude in C minor (just intonation)', bachCMinor),
  demo('bach_cmajor', 'Bach Prelude in C major (just intonation)', bachCMajor),
  demo('zelda_lullaby', "Zelda's Lullaby (just intonation)", zeldaLullaby),
  demo('wet_hands', 'Minecraft: Wet Hands (just intonation)', wetHands),
  demo('cerebrawl', 'Plants vs. Zombies: Cerebrawl (just intonation)', cerebrawl),
]
