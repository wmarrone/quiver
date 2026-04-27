import { randomBytes } from 'node:crypto'

const SLUG_LENGTH = 24
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const ALPHABET_SIZE = ALPHABET.length

/**
 * CSPRNG-based opaque public identifier: exactly 24 lowercase alphanumeric characters.
 */
export function generateSlug(): string {
  const bytes = randomBytes(SLUG_LENGTH)
  let s = ''
  for (let i = 0; i < SLUG_LENGTH; i++) {
    s += ALPHABET[bytes[i]! % ALPHABET_SIZE]!
  }
  return s
}
