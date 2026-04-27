import { randomBytes } from 'node:crypto'

/** RFC 4648 base32 without padding, 20 bytes -> 32 characters. */
function bytesToBase32(buf: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) {
    out += alphabet[(value << (5 - bits)) & 31]
  }
  return out
}

/**
 * CSPRNG challenge value for `auth_domain.verification_token` (DNS TXT at `_quiver-verify.<domain>`).
 * @see docs/identity-and-auth-architecture.md §7.2
 */
export function newAuthDomainDnsVerificationValue(): string {
  return `quiver-verify=${bytesToBase32(randomBytes(20))}`
}
