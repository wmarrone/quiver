import { createHash, randomBytes } from 'node:crypto'

/** High-entropy raw access token (URL-safe base64). */
export function generateAccessToken(): string {
  return randomBytes(32).toString('base64url')
}

/** SHA-256 hex digest of raw token for storage. */
export function hashAccessToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex')
}

/** SHA-256 hex of a verification secret (OTP code, etc.). */
export function hashVerificationSecret(secret: string): string {
  return createHash('sha256').update(secret.trim(), 'utf8').digest('hex')
}

/** Six-digit numeric OTP. */
export function generateNumericOtp(): string {
  const n = randomBytes(4).readUInt32BE(0) % 1_000_000
  return n.toString().padStart(6, '0')
}

/** Last four digits of a phone string (digits only). */
export function phoneLastFour(phone: string | null | undefined): string | null {
  if (phone == null) return null
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 4) return null
  return digits.slice(-4)
}
