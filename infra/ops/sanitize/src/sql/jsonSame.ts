/**
 * Removes whitespace that sits outside JSON strings. MySQL prints JSON with a space after each
 * comma and colon. JSON.stringify prints none.
 */
export function compactJson(text: string): string {
  let out = ''
  let inString = false
  let escaped = false
  for (const char of text) {
    if (inString) {
      out += char
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') {
      inString = true
      out += char
    } else if (char !== ' ' && char !== '\n' && char !== '\r' && char !== '\t') {
      out += char
    }
  }
  return out
}

/**
 * True only when writing `next` back would store the value MySQL already holds. The stored text,
 * compacted, must equal the serialized document. Any difference, including a number JavaScript
 * would rewrite (1.0 or a very large integer), reports false and the row is written as before.
 */
export function sameJson(stored: unknown, next: unknown): boolean {
  const text =
    typeof stored === 'string'
      ? stored
      : stored instanceof Uint8Array
        ? Buffer.from(stored).toString('utf8')
        : null
  if (text === null) return false
  return compactJson(text) === JSON.stringify(next)
}
