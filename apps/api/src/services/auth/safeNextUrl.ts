import { getAuthRedirectAllowlistHosts } from '../../config/env'

// Rejects backslashes and ASCII control characters (including \t, \n, \r, NUL) before URL parsing.
// eslint-disable-next-line no-control-regex
const UNSAFE_NEXT_CHARS_RE = /[\\\u0000-\u001f\u007f]/

function allowlist(): Set<string> {
  return getAuthRedirectAllowlistHosts()
}

/**
 * Resolves a post-login `next` value against an allowlist. Invalid values fall back to the SPA home.
 */
export function getSafeNextUrl(
  next: string | undefined,
  options: { spaBaseUrl: string; defaultPath: string },
): string {
  const allow = allowlist()
  const appOrigin = new URL(options.spaBaseUrl).origin
  const fallback = new URL(options.defaultPath, options.spaBaseUrl).toString()
  if (next == null || next.trim().length === 0) {
    return fallback
  }
  const t = next.trim()
  if (UNSAFE_NEXT_CHARS_RE.test(t)) {
    return fallback
  }
  if (t.startsWith('/')) {
    if (t.startsWith('//')) {
      return fallback
    }
    let resolved: URL
    try {
      resolved = new URL(t, options.spaBaseUrl)
    } catch {
      return fallback
    }
    if (resolved.origin !== appOrigin) {
      return fallback
    }
    return resolved.toString()
  }
  let u: URL
  try {
    u = new URL(t)
  } catch {
    return fallback
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    return fallback
  }
  const hostKey = u.host.toLowerCase()
  if (allow.has(hostKey) || allow.has(u.hostname.toLowerCase())) {
    return u.toString()
  }
  return fallback
}

export function isNextUrlAllowed(url: string): boolean {
  if (UNSAFE_NEXT_CHARS_RE.test(url)) {
    return false
  }
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  const allow = allowlist()
  return allow.has(u.host.toLowerCase()) || allow.has(u.hostname.toLowerCase())
}
