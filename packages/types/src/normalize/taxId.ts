import { emptyToNull, failResult, okResult, type NormalizeResult } from './types.js'

/**
 * EIN: strips punctuation, requires 9 digits, stores digits-only.
 */
export function normalizeEin(raw: string | null | undefined): NormalizeResult<string> {
  const empty = emptyToNull(raw)
  if (empty == null) {
    return { ok: true, value: null, changed: raw != null && String(raw).trim().length === 0 }
  }
  const digits = empty.replace(/\D/g, '')
  if (digits.length !== 9) {
    return failResult('tax ID must be a 9-digit EIN')
  }
  return okResult(digits, digits !== empty)
}

/** Display EIN as `XX-XXXXXXX`. */
export function formatEin(digits: string | null | undefined): string {
  if (digits == null || digits.trim().length === 0) return ''
  const d = digits.replace(/\D/g, '')
  if (d.length !== 9) return digits
  return `${d.slice(0, 2)}-${d.slice(2)}`
}
