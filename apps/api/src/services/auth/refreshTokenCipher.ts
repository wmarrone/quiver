import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto'

const PREFIX = 'v1:'
const IV_LENGTH = 12
const TAG_LENGTH = 16
const KEY_LENGTH = 32

/**
 * Derive a 32-byte AES key from the session secret via HMAC-SHA256 (HKDF-like).
 * Optional `TOKEN_ENCRYPTION_KEY` (64 hex chars or raw ≥32 chars) overrides derivation.
 */
export function resolveRefreshTokenEncryptionKey(sessionSecret: string): Buffer {
  const override = process.env.TOKEN_ENCRYPTION_KEY
  if (override != null && override.length > 0) {
    if (/^[0-9a-fA-F]{64}$/.test(override)) {
      return Buffer.from(override, 'hex')
    }
    if (override.length >= KEY_LENGTH) {
      return Buffer.from(override.slice(0, KEY_LENGTH), 'utf8')
    }
    return createHash('sha256').update(override, 'utf8').digest()
  }
  return createHmac('sha256', sessionSecret).update('quiver-refresh-token-v1').digest()
}

/**
 * Encrypt a Cognito refresh token for storage in the session blob (AES-256-GCM).
 * Output: `v1:` + base64url(iv || ciphertext || tag)
 */
export function encryptRefreshToken(plaintext: string, key: Buffer): string {
  const iv = randomBytes(IV_LENGTH)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return PREFIX + Buffer.concat([iv, ciphertext, tag]).toString('base64url')
}

/**
 * Decrypt a value produced by {@link encryptRefreshToken}.
 * Returns null if the ciphertext is malformed or authentication fails.
 * Plaintext (pre-migration) values that do not start with `v1:` are returned as-is
 * so existing sessions keep working through the deploy.
 */
export function decryptRefreshToken(stored: string, key: Buffer): string | null {
  if (!stored.startsWith(PREFIX)) {
    // Legacy plaintext session value — accept during rollout.
    return stored.length > 0 ? stored : null
  }
  let raw: Buffer
  try {
    raw = Buffer.from(stored.slice(PREFIX.length), 'base64url')
  } catch {
    return null
  }
  if (raw.length < IV_LENGTH + TAG_LENGTH + 1) {
    return null
  }
  const iv = raw.subarray(0, IV_LENGTH)
  const tag = raw.subarray(raw.length - TAG_LENGTH)
  const ciphertext = raw.subarray(IV_LENGTH, raw.length - TAG_LENGTH)
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}
