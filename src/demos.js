import { t } from './i18n.js'
import bachCMinor from './scores/bach_cminor.js?raw'
import bachCMajor from './scores/bach_cmajor.js?raw'
import twinkle from './scores/twinkle.js?raw'
import zeldaLullaby from './scores/zelda_lullaby.js?raw'
import wetHands from './scores/wet_hands.js?raw'
import cerebrawl from './scores/cerebrawl.js?raw'

// Demo scores, shared by the Examples folder in the sidebar and the practice page. The id does not change with the UI language; the practice page uses it as a key.
// name is a getter that translates on access: modules are imported before initLang runs in main.js, so translating at import time would always give the default language
const demo = (id, key, code) => ({ id, code, get name() { return t(key) } })

export const DEMOS = [
  demo('twinkle', 'Twinkle Twinkle Little Star', twinkle),
  demo('bach_cminor', 'Bach Prelude in C minor', bachCMinor),
  demo('bach_cmajor', 'Bach Prelude in C major', bachCMajor),
  demo('zelda_lullaby', "Zelda's Lullaby", zeldaLullaby),
  demo('wet_hands', 'Minecraft: Wet Hands', wetHands),
  demo('cerebrawl', 'Cerebrawl - PvZ', cerebrawl),
]
