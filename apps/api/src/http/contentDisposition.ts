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
