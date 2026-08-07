/**
 * Result of a pure normalizer. Import UI uses `changed` to show diffs and
 * `message` for per-cell errors — Zod `.transform()` alone cannot express that.
 */
export interface NormalizeResult<T> {
  ok: boolean
  value: T | null
  /** True when output differs from the raw input (after trivial empty→null). */
  changed: boolean
  /** Why normalization failed (for per-cell errors). */
  message?: string
}

export function okResult<T>(value: T, changed: boolean): NormalizeResult<T> {
  return { ok: true, value, changed }
}

export function failResult<T = never>(message: string): NormalizeResult<T> {
  return { ok: false, value: null, changed: false, message }
}

export function emptyToNull(raw: string | null | undefined): string | null {
  if (raw == null) return null
  const t = raw.trim()
  return t.length === 0 ? null : t
}
