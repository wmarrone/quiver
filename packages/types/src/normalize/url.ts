import { emptyToNull, failResult, okResult, type NormalizeResult } from './types.js'

/**
 * Defaults a missing scheme to `https://`, lowercases the host, strips a
 * trailing slash on bare-origin URLs, and preserves path case.
 */
export function normalizeUrl(raw: string | null | undefined): NormalizeResult<string> {
  const empty = emptyToNull(raw)
  if (empty == null) {
    return { ok: true, value: null, changed: raw != null && String(raw).trim().length === 0 }
  }

  let candidate = empty
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    candidate = `https://${candidate}`
  }

  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    return failResult('must be a valid URL')
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return failResult('URL scheme must be http or https')
  }

  parsed.hostname = parsed.hostname.toLowerCase()

  // Strip trailing slash on bare-origin URLs (path is `/` only, no query/hash).
  let out = parsed.toString()
  if (
    (parsed.pathname === '/' || parsed.pathname === '') &&
    parsed.search === '' &&
    parsed.hash === ''
  ) {
    out = out.replace(/\/$/, '')
  }

  return okResult(out, out !== empty)
}
