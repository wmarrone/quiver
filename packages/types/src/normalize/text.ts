import { emptyToNull, failResult, okResult, type NormalizeResult } from './types.js'

/**
 * Trim and collapse internal whitespace (`\s+` → single space).
 * Use for name-like and address fields — not for identifiers where interior
 * characters are meaningful.
 */
export function normalizeText(raw: string | null | undefined): NormalizeResult<string> {
  if (raw == null) {
    return { ok: true, value: null, changed: false }
  }
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    return { ok: true, value: null, changed: raw.length > 0 }
  }
  const collapsed = trimmed.replace(/\s+/g, ' ')
  return okResult(collapsed, collapsed !== raw)
}

/** Trim only — no whitespace collapse. Use for serial numbers, internal codes, etc. */
export function normalizeTrimmed(raw: string | null | undefined): NormalizeResult<string> {
  if (raw == null) {
    return { ok: true, value: null, changed: false }
  }
  const empty = emptyToNull(raw)
  if (empty == null) {
    return { ok: true, value: null, changed: raw.length > 0 }
  }
  return okResult(empty, empty !== raw)
}

export function normalizeTextOrFail(
  raw: string | null | undefined,
  max: number,
  collapseWhitespace: boolean,
): NormalizeResult<string> {
  const r = collapseWhitespace ? normalizeText(raw) : normalizeTrimmed(raw)
  if (!r.ok) return r
  if (r.value == null) return r
  if (r.value.length > max) {
    return failResult(`must be at most ${max} characters`)
  }
  return r
}
