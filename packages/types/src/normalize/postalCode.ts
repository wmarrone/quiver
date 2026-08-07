import { emptyToNull, failResult, okResult, type NormalizeResult } from './types.js'

/**
 * Accepts `43215`, `43215-1234`, `432151234`; emits ZIP5 or ZIP+4.
 * Rejects 4- or 6-digit input rather than guessing.
 */
export function normalizeUsPostalCode(raw: string | null | undefined): NormalizeResult<string> {
  const empty = emptyToNull(raw)
  if (empty == null) {
    return { ok: true, value: null, changed: raw != null && String(raw).trim().length === 0 }
  }
  const digits = empty.replace(/\D/g, '')
  if (digits.length === 5) {
    const out = digits
    return okResult(out, out !== empty)
  }
  if (digits.length === 9) {
    const out = `${digits.slice(0, 5)}-${digits.slice(5)}`
    return okResult(out, out !== empty)
  }
  return failResult('postal code must be a 5-digit ZIP or ZIP+4')
}
