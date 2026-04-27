/** Matches org/user/location relationship slug format (Plan 01 §4). */
const SLUG_MAX = 24
const SLUG_RE = /^[a-z0-9]+$/i

export function isValidResourceSlug(s: string): boolean {
  return s.length > 0 && s.length <= SLUG_MAX && SLUG_RE.test(s)
}

/**
 * @returns `undefined` = missing; `null` = empty; `'invalid'` = bad format; `string` = ok
 */
export function parseResourceSlugParam(
  raw: string | string[] | undefined,
): string | null | 'invalid' {
  if (Array.isArray(raw)) {
    return parseResourceSlugParam(raw[0])
  }
  if (raw == null) {
    return null
  }
  const s = raw.trim()
  if (s.length === 0) {
    return null
  }
  if (!isValidResourceSlug(s)) {
    return 'invalid'
  }
  return s
}
