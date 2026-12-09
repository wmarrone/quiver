import { slugField } from '@quiver/types'

// Rejects backslashes and ASCII control characters (including \t, \n, \r, NUL) before URL parsing.
// eslint-disable-next-line no-control-regex
const UNSAFE_NEXT_CHARS_RE = /[\\\u0000-\u001f\u007f]/

function normalizeRelativePath(raw: string | undefined, currentOrigin: string): string {
  if (raw == null || raw.trim().length === 0) return '/'
  const t = raw.trim()
  if (UNSAFE_NEXT_CHARS_RE.test(t)) return '/'
  if (!t.startsWith('/') || t.startsWith('//')) return '/'
  let resolved: URL
  try {
    resolved = new URL(t, currentOrigin)
  } catch {
    return '/'
  }
  if (resolved.origin !== currentOrigin) return '/'
  return `${resolved.pathname}${resolved.search}`
}

/**
 * Build the `next` parameter sent from AuthInitiatePage.
 * Preserves only the validated pathname and a validated `practice` slug (never raw `search`, so
 * `auth_error` and arbitrary query params never ride along).
 */
export function buildSignInNextFromLocation(
  from: { pathname?: string; search?: string } | null | undefined,
  currentOrigin: string = window.location.origin,
): string {
  const pathname = normalizeRelativePath(from?.pathname, currentOrigin).split('?')[0] || '/'
  const rawSearch = from?.search
  if (rawSearch == null || rawSearch.length === 0) return pathname
  const params = new URLSearchParams(rawSearch)
  const rawPractice = params.get('practice')?.trim()
  if (rawPractice == null || rawPractice.length === 0) return pathname
  const parsed = slugField.safeParse(rawPractice)
  if (!parsed.success) return pathname
  return `${pathname}?practice=${parsed.data}`
}

/**
 * Validate `next` on SelectOrgPage: accepts a hardened relative path OR converts a same-origin
 * absolute http/https URL (produced by server `resolvePostLoginNextUrl`) to path + query while
 * rejecting all cross-origin URLs, scheme tricks, backslashes, and control characters.
 */
export function safeNextPath(
  raw: string | null,
  currentOrigin: string = window.location.origin,
): string {
  if (raw == null || raw.trim().length === 0) return '/'
  const t = raw.trim()
  if (UNSAFE_NEXT_CHARS_RE.test(t)) return '/'
  if (t.startsWith('/')) {
    return normalizeRelativePath(t, currentOrigin)
  }
  let parsed: URL
  try {
    parsed = new URL(t)
  } catch {
    return '/'
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '/'
  if (parsed.origin !== currentOrigin) return '/'
  return `${parsed.pathname}${parsed.search}`
}
