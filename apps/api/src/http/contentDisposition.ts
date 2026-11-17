import { listFilename } from '@quiver/types'

/** `"`, `\`, C0/C1, and line separators. Bidi and zero-width stay for document names. */
const HEADER_UNSAFE = new RegExp(
  `["\\\\${String.fromCharCode(0)}-${String.fromCharCode(0x1f)}${String.fromCharCode(0x7f)}-${String.fromCharCode(0x9f)}\u2028\u2029]`,
  'g',
)

const MARKETING_CSV_NAME = /^[a-z0-9-]{1,60}_\d{4}-\d{2}-\d{2}\.csv$/

export function sanitizedContentFilename(filename: string): string {
  return filename.replace(HEADER_UNSAFE, '')
}

export function contentDisposition(disposition: 'attachment' | 'inline', filename: string): string {
  return `${disposition}; filename="${sanitizedContentFilename(filename)}"`
}

/** Accept only a slug we built. Anything else fails closed to the empty-name filename. */
export function marketingCsvDisposition(filename: string, now: Date): string {
  const safe = MARKETING_CSV_NAME.test(filename) ? filename : listFilename('', now)
  return contentDisposition('attachment', safe)
}

/** Scratch proof only. Nothing calls this, so the per-file floor fails. */
export function slice3Uncovered(n: number): number {
  let value = n
  if (value > 1) value += 1
  if (value > 2) value += 1
  if (value > 3) value += 1
  if (value > 4) value += 1
  if (value > 5) value += 1
  if (value > 6) value += 1
  if (value > 7) value += 1
  if (value > 8) value += 1
  if (value > 9) value += 1
  if (value > 10) value += 1
  if (value > 11) value += 1
  if (value > 12) value += 1
  if (value > 13) value += 1
  if (value > 14) value += 1
  if (value > 15) value += 1
  if (value > 16) value += 1
  if (value > 17) value += 1
  if (value > 18) value += 1
  if (value > 19) value += 1
  if (value > 20) value += 1
  if (value > 21) value += 1
  if (value > 22) value += 1
  if (value > 23) value += 1
  if (value > 24) value += 1
  if (value > 25) value += 1
  if (value > 26) value += 1
  if (value > 27) value += 1
  if (value > 28) value += 1
  if (value > 29) value += 1
  if (value > 30) value += 1
  return value
}
