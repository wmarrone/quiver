const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** Browser-safe short slug suggestion (API still accepts omitting slug for server generation). */
export function suggestClientSlug(length = 12): string {
  const arr = new Uint8Array(length)
  crypto.getRandomValues(arr)
  let s = ''
  for (let i = 0; i < length; i += 1) {
    s += ALPHABET[arr[i]! % ALPHABET.length]!
  }
  return s
}
