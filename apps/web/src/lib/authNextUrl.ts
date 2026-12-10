import { hasUnsafeNextUrlChars, slugField } from '@quiver/types'

function rebuildPathWithValidatedPractice(pathname: string, rawSearch: string | undefined): string {
  const cleanPath = pathname.length > 0 ? pathname : '/'
  if (rawSearch == null || rawSearch.length === 0) return cleanPath
  const params = new URLSearchParams(rawSearch)
  const rawPractice = params.get('practice')?.trim()
  if (rawPractice == null || rawPractice.length === 0) return cleanPath
  const parsed = slugField.safeParse(rawPractice)
  if (!parsed.success) return cleanPath
  return `${cleanPath}?practice=${parsed.data}`
}

function parseSafeRelativeUrl(raw: string | undefined, currentOrigin: string): URL | null {
  if (raw == null || raw.trim().length === 0) return null
  const t = raw.trim()
  if (hasUnsafeNextUrlChars(t)) return null
  if (!t.startsWith('/') || t.startsWith('//')) return null
  let resolved: URL
  try {
    resolved = new URL(t, currentOrigin)
  } catch {
    return null
  }
  if (resolved.origin !== currentOrigin) return null
  return resolved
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
  const resolved = parseSafeRelativeUrl(from?.pathname, currentOrigin)
  const pathname = resolved?.pathname ?? '/'
  return rebuildPathWithValidatedPractice(pathname, from?.search)
}

/**
 * Validate `next` on SelectOrgPage: accepts a hardened relative path OR converts a same-origin
 * absolute http/https URL (produced by server `resolvePostLoginNextUrl`) to validated pathname +
 * validated `practice` slug only (dropping `auth_error` and any unknown query params per BH245S-1 /
 * BH245C-2), while rejecting cross-origin URLs, scheme tricks, backslashes, and control characters.
 */
export function safeNextPath(
  raw: string | null,
  currentOrigin: string = window.location.origin,
): string {
  if (raw == null || raw.trim().length === 0) return '/'
  const t = raw.trim()
  if (hasUnsafeNextUrlChars(t)) return '/'
  if (t.startsWith('/')) {
    const resolved = parseSafeRelativeUrl(t, currentOrigin)
    if (resolved == null) return '/'
    return rebuildPathWithValidatedPractice(resolved.pathname, resolved.search)
  }
  let parsed: URL
  try {
    parsed = new URL(t)
  } catch {
    return '/'
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '/'
  if (parsed.origin !== currentOrigin) return '/'
  return rebuildPathWithValidatedPractice(parsed.pathname, parsed.search)
}
