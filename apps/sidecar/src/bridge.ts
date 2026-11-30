import { USERS_ME_MESSAGE_TYPE } from './messageType.js'
import { SUNO_APP_ORIGIN } from './runtimeConfig.js'
import type { IdentitySignals } from './types.js'
import { mapUsersMeCache } from './usersMe.js'

export { USERS_ME_MESSAGE_TYPE }

export function isUsersMeBridgeEvent(
  event: MessageEvent,
  expectedOrigin = SUNO_APP_ORIGIN,
  expectedSource: Window | null = typeof window !== 'undefined' ? window : null,
): boolean {
  if (event.origin !== expectedOrigin) return false
  if (expectedSource === null || event.source !== expectedSource) return false
  const data = event.data
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return false
  return (data as { type?: unknown }).type === USERS_ME_MESSAGE_TYPE
}

export function staffFromBridgeEvent(
  event: MessageEvent,
  expectedOrigin = SUNO_APP_ORIGIN,
  expectedSource: Window | null = typeof window !== 'undefined' ? window : null,
): IdentitySignals | null {
  if (!isUsersMeBridgeEvent(event, expectedOrigin, expectedSource)) return null
  const payload = (event.data as { payload?: unknown }).payload
  return mapUsersMeCache(payload)
}
