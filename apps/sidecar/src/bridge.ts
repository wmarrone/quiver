import { APP_ORIGIN } from './classify.js'
import { USERS_ME_MESSAGE_TYPE } from './messageType.js'
import type { IdentitySignals } from './types.js'
import { mapUsersMeCache } from './usersMe.js'

export { USERS_ME_MESSAGE_TYPE }

export function isUsersMeBridgeEvent(event: MessageEvent): boolean {
  if (event.origin !== APP_ORIGIN) return false
  const data = event.data
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return false
  return (data as { type?: unknown }).type === USERS_ME_MESSAGE_TYPE
}

export function staffFromBridgeEvent(event: MessageEvent): IdentitySignals | null {
  if (!isUsersMeBridgeEvent(event)) return null
  const payload = (event.data as { payload?: unknown }).payload
  return mapUsersMeCache(payload)
}
