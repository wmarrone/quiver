import { emptyToNull, failResult, okResult, type NormalizeResult } from './types.js'

export type NormalizedUsPhone = {
  e164: string
  ext: string | null
}

/**
 * US phone normalizer (hand-rolled, no libphonenumber).
 *
 * Strips punctuation; tolerates leading `1` / `+1`; requires exactly 10 national
 * digits; extracts extensions from `x123`, `ext 123`, `ext. 123`, `extension 123`,
 * `#123`. International support would mean revisiting this (and likely adding a
 * dependency) — Quiver is US-only today.
 */
export function normalizeUsPhone(
  raw: string | null | undefined,
): NormalizeResult<NormalizedUsPhone> {
  if (raw == null) {
    return { ok: true, value: null, changed: false }
  }
  const empty = emptyToNull(raw)
  if (empty == null) {
    return { ok: true, value: null, changed: raw.length > 0 }
  }

  let working = empty
  let ext: string | null = null

  const extMatch = working.match(/(?:\s*(?:ext\.?|extension|x|#)\s*)(\d{1,10})\s*$/i)
  if (extMatch != null && extMatch.index != null) {
    ext = extMatch[1] ?? null
    working = working.slice(0, extMatch.index).trim()
  }

  const digits = working.replace(/\D/g, '')
  let national = digits
  if (digits.length === 11 && digits.startsWith('1')) {
    national = digits.slice(1)
  } else if (digits.length !== 10) {
    return failResult('phone must be a 10-digit US number')
  }

  if (national.length !== 10 || !/^\d{10}$/.test(national)) {
    return failResult('phone must be a 10-digit US number')
  }

  // NANP: area code and exchange cannot start with 0 or 1.
  if (national[0] === '0' || national[0] === '1' || national[3] === '0' || national[3] === '1') {
    return failResult('phone is not a valid US number')
  }

  const e164 = `+1${national}`
  const changed = e164 !== empty || ext != null
  return okResult({ e164, ext }, changed)
}

/**
 * Fax lines: same E.164 rules, but extensions are ignored (no fax_ext column).
 */
export function normalizeUsFax(raw: string | null | undefined): NormalizeResult<string> {
  const r = normalizeUsPhone(raw)
  if (!r.ok) return failResult(r.message ?? 'fax is not a valid US number')
  if (r.value == null) return { ok: true, value: null, changed: r.changed }
  return okResult(r.value.e164, r.changed || r.value.ext != null)
}
