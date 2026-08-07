/**
 * Display formatter for E.164 US phones. Passes unparseable input through
 * unchanged so it can never blank out a field.
 */
export function formatUsPhone(
  e164: string | null | undefined,
  ext?: string | null,
): string {
  if (e164 == null || e164.trim().length === 0) return ''
  const digits = e164.replace(/\D/g, '')
  let national = digits
  if (digits.length === 11 && digits.startsWith('1')) {
    national = digits.slice(1)
  }
  if (national.length !== 10) {
    return e164
  }
  const formatted = `(${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`
  const extTrim = ext?.trim()
  if (extTrim != null && extTrim.length > 0) {
    return `${formatted} x${extTrim}`
  }
  return formatted
}
