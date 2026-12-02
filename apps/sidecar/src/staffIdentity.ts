import type { StaffIdentityMatch } from './types.js'

/**
 * Normalize an email string for case-insensitive equality.
 * Returns null for non-strings, whitespace-only values, display names, or malformed addresses.
 */
export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const trimmed = input.trim().toLowerCase()
  if (trimmed.length === 0 || /\s/.test(trimmed)) return null
  const parts = trimmed.split('@')
  if (parts.length !== 2) return null
  const [local, domain] = parts
  if (!local || !domain) return null
  return trimmed
}

/**
 * Shared-PC staff identity check (BH243R2-1, OQ-5).
 * Suno identity can only ever block a lookup, never authorize one:
 * - Unobserved/invalid Suno email -> 'not_observed' (renders "Not you?" reminder)
 * - Observed Suno email with missing/invalid Quiver email -> 'mismatch' (fail-closed)
 * - Normalized exact equality -> 'match', else 'mismatch'
 */
export function evaluateStaffIdentityMatch(
  sunoStaffEmail: unknown,
  quiverSessionEmail: unknown,
): StaffIdentityMatch {
  const suno = normalizeEmail(sunoStaffEmail)
  if (suno === null) return 'not_observed'
  const quiver = normalizeEmail(quiverSessionEmail)
  if (quiver === null) return 'mismatch'
  return suno === quiver ? 'match' : 'mismatch'
}
