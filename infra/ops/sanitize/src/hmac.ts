import { createHmac } from 'node:crypto'

/** UTF-8 parts joined by 0x00. The counter, when present, is the decimal string of n. */
export function hmacMessage(parts: readonly string[]): string {
  return parts.join('\u0000')
}

export function hmacHex(pepper: string, parts: readonly string[]): string {
  return createHmac('sha256', Buffer.from(pepper, 'utf8'))
    .update(hmacMessage(parts), 'utf8')
    .digest('hex')
}

/** First n hex characters of HMAC-SHA256(pepper, table 0x00 column 0x00 value [0x00 counter]). */
export function h(pepper: string, parts: readonly string[], n: number): string {
  return hmacHex(pepper, parts).slice(0, n)
}

/** First 8 hex characters as an integer, modulo 10^k, zero-padded to k digits. */
export function d(pepper: string, parts: readonly string[], k: number): string {
  const value = Number.parseInt(hmacHex(pepper, parts).slice(0, 8), 16)
  const mod = 10 ** k
  return String(value % mod).padStart(k, '0')
}
