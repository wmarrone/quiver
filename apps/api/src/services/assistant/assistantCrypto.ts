import { createHash, createHmac, randomBytes } from 'node:crypto'

export const ASSISTANT_TX_TTL_MS = 10 * 60 * 1000
export const ASSISTANT_CODE_TTL_MS = 60 * 1000
export const ASSISTANT_OPAQUE_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000
export const ASSISTANT_OPAQUE_IDLE_MS = 14 * 24 * 60 * 60 * 1000
export const ASSISTANT_EXPIRY_CLEANUP_CAP = 3
export const ASSISTANT_ACCESS_TTL_SECONDS = 15 * 60

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url')
}

export function pkceS256Challenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

export type GrantSecretEnvelope = {
  cognitoRefresh: string
  /** Present only until the authorization code is consumed. */
  connectorRefresh: string | null
}

export function encodeGrantSecret(secret: GrantSecretEnvelope): string {
  return JSON.stringify({
    v: 1,
    cognitoRefresh: secret.cognitoRefresh,
    connectorRefresh: secret.connectorRefresh,
  })
}

export function decodeGrantSecret(plaintext: string): GrantSecretEnvelope {
  if (plaintext.startsWith('{')) {
    try {
      const parsed = JSON.parse(plaintext) as {
        cognitoRefresh?: unknown
        connectorRefresh?: unknown
      }
      if (typeof parsed.cognitoRefresh === 'string' && parsed.cognitoRefresh.length > 0) {
        return {
          cognitoRefresh: parsed.cognitoRefresh,
          connectorRefresh:
            typeof parsed.connectorRefresh === 'string' && parsed.connectorRefresh.length > 0
              ? parsed.connectorRefresh
              : null,
        }
      }
    } catch {
      // Fall through to a raw refresh string.
    }
  }
  return { cognitoRefresh: plaintext, connectorRefresh: null }
}

export function htmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function connectCsrfToken(sessionSecret: string, userId: number, expMs: number): string {
  const payload = `${userId}.${expMs}`
  const mac = createHmac('sha256', sessionSecret).update(`connect.${payload}`).digest('base64url')
  return `${payload}.${mac}`
}

export function verifyConnectCsrf(
  sessionSecret: string,
  userId: number,
  token: string,
  nowMs: number,
): boolean {
  const parts = token.split('.')
  if (parts.length !== 3) return false
  const uid = Number(parts[0])
  const exp = Number(parts[1])
  if (!Number.isFinite(uid) || uid !== userId) return false
  if (!Number.isFinite(exp) || exp < nowMs) return false
  const expected = connectCsrfToken(sessionSecret, userId, exp)
  return expected === token
}
