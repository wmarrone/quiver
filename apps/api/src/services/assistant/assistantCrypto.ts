import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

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

/** Purpose-separated key. The session secret is not used as the HMAC key directly. */
export function connectCsrfKey(sessionSecret: string): Buffer {
  return createHmac('sha256', sessionSecret).update('quiver.assistant.connect-csrf.v1').digest()
}

export function connectCsrfToken(
  sessionSecret: string,
  userId: number,
  sessionId: string,
  expMs: number,
): string {
  const payload = Buffer.from(`${userId}.${expMs}.${sessionId}`, 'utf8').toString('base64url')
  const mac = createHmac('sha256', connectCsrfKey(sessionSecret))
    .update(payload)
    .digest('base64url')
  return `${payload}.${mac}`
}

export function verifyConnectCsrf(
  sessionSecret: string,
  userId: number,
  sessionId: string,
  token: string,
  nowMs: number,
): boolean {
  const dot = token.lastIndexOf('.')
  if (dot <= 0) return false
  const payload = token.slice(0, dot)
  let decoded: string
  try {
    decoded = Buffer.from(payload, 'base64url').toString('utf8')
  } catch {
    return false
  }
  const first = decoded.indexOf('.')
  const second = decoded.indexOf('.', first + 1)
  if (first <= 0 || second <= first) return false
  const uid = Number(decoded.slice(0, first))
  const exp = Number(decoded.slice(first + 1, second))
  const boundSession = decoded.slice(second + 1)
  if (!Number.isFinite(uid) || uid !== userId) return false
  if (boundSession !== sessionId) return false
  if (!Number.isFinite(exp) || exp < nowMs) return false
  const expected = connectCsrfToken(sessionSecret, userId, sessionId, exp)
  const left = Buffer.from(token)
  const right = Buffer.from(expected)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}
