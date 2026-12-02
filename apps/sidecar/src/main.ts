import { USERS_ME_MESSAGE_TYPE } from './messageType.js'
import { SUNO_APP_ORIGIN } from './runtimeConfig.js'

// Ask B: static MAIN world. Do not walk window keys. Do not call any host.
// Cache locator is unknown — post an empty allowlisted envelope until a live
// pass names the in-memory path. Isolated world origin-checks this message.
window.postMessage({ type: USERS_ME_MESSAGE_TYPE, payload: null }, SUNO_APP_ORIGIN)
