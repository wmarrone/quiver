import { createHmac, timingSafeEqual } from 'node:crypto'

const MAX_AGE_MS = 15 * 60 * 1000

type StatePayload = { n: string; next: string; t: number }

/**
 * HMAC state for OAuth `state` to carry `next` and bind CSRF
 * (see docs/identity-and-auth-architecture.md §5.2).
 */
export function createSignedOAuthState(next: string, secret: string): string {
  const payload: StatePayload = {
    n: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    next,
    t: Date.now(),
  }
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  const sig = createHmac('sha256', secret).update(body).digest()
  return Buffer.concat([Buffer.from([1]), body, sig]).toString('base64url')
}

export function parseSignedOAuthState(
  state: string | undefined,
  secret: string,
): { next: string } | null {
  if (state == null || state.length === 0) {
    return null
  }
  let raw: Buffer
  try {
    raw = Buffer.from(state, 'base64url')
  } catch {
    return null
  }
  if (raw.length < 1 + 32 + 2) {
    return null
  }
  if (raw[0] !== 1) {
    return null
  }
  const body = raw.subarray(1, raw.length - 32)
  const sig = raw.subarray(raw.length - 32)
  const expected = createHmac('sha256', secret).update(body).digest()
  if (sig.length !== expected.length || !timingSafeEqual(sig, expected)) {
    return null
  }
  let payload: StatePayload
  try {
    payload = JSON.parse(body.toString('utf8')) as StatePayload
  } catch {
    return null
  }
  if (Date.now() - payload.t > MAX_AGE_MS) {
    return null
  }
  return { next: payload.next }
}
