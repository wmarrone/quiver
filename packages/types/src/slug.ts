const SLUG_LENGTH = 24
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const ALPHABET_SIZE = ALPHABET.length

/**
 * CSPRNG-based opaque public identifier: exactly 24 lowercase alphanumeric characters.
 * Uses globalThis.crypto.getRandomValues — works in browsers and Node.js 19+.
 */
export function generateSlug(): string {
  const bytes = new Uint8Array(SLUG_LENGTH)
  globalThis.crypto.getRandomValues(bytes)
  let s = ''
  for (let i = 0; i < SLUG_LENGTH; i++) {
    s += ALPHABET[bytes[i]! % ALPHABET_SIZE]!
  }
  return s
}
