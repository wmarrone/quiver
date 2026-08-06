import { describe, expect, it } from 'vitest'
import {
  decryptRefreshToken,
  encryptRefreshToken,
  resolveRefreshTokenEncryptionKey,
} from '../../../services/auth/refreshTokenCipher'

describe('refreshTokenCipher', () => {
  const key = resolveRefreshTokenEncryptionKey('0'.repeat(32))

  it('round-trips a refresh token', () => {
    const plaintext = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.refresh.token'
    const sealed = encryptRefreshToken(plaintext, key)
    expect(sealed.startsWith('v1:')).toBe(true)
    expect(sealed).not.toContain(plaintext)
    expect(decryptRefreshToken(sealed, key)).toBe(plaintext)
  })

  it('accepts legacy plaintext values during rollout', () => {
    const legacy = 'legacy-refresh-token-value'
    expect(decryptRefreshToken(legacy, key)).toBe(legacy)
  })

  it('returns null for tampered ciphertext', () => {
    const sealed = encryptRefreshToken('secret', key)
    const tampered = sealed.slice(0, -4) + 'XXXX'
    expect(decryptRefreshToken(tampered, key)).toBeNull()
  })

  it('derives a stable 32-byte key from the session secret', () => {
    const a = resolveRefreshTokenEncryptionKey('same-secret-value-32chars!!!!!!')
    const b = resolveRefreshTokenEncryptionKey('same-secret-value-32chars!!!!!!')
    expect(a.equals(b)).toBe(true)
    expect(a.length).toBe(32)
  })
})
