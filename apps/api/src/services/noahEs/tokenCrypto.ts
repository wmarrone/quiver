import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/** Fixed-length stand-in so a short or malformed token still produces an HMAC. */
export const NOAH_ES_TOKEN_DUMMY = Buffer.alloc(32, 0x5a)

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

/** 32-byte token, or the fixed dummy when the presented value is not exactly 32 bytes. */
export function tokenMaterial(raw: string): Buffer {
  if (!TOKEN_PATTERN.test(raw)) {
    return NOAH_ES_TOKEN_DUMMY
  }
  const buf = Buffer.from(raw, 'base64url')
  if (buf.length !== 32) {
    return NOAH_ES_TOKEN_DUMMY
  }
  return buf
}

export function mintUrlSafeToken(): { raw: string; bytes: Buffer } {
  const bytes = randomBytes(32)
  return { raw: bytes.toString('base64url'), bytes }
}

export function hmacSha256(pepper: string, data: Buffer): Buffer {
  return createHmac('sha256', pepper).update(data).digest()
}

export function digestsEqual(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) {
    return false
  }
  return timingSafeEqual(a, b)
}
