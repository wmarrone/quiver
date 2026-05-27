export type SunoPaginatedResponse<T> = {
  results?: T[]
  next?: string | null
  count?: number
  /** Some APIs nest pagination metadata. */
  links?: { next?: string | null }
}

/**
 * Resolve Suno `next` links (relative or absolute) against the configured API base.
 * Rewrites the host to `apiBaseUrl` when Suno returns a different origin in `next`.
 */
export function resolveSunoPaginationUrl(apiBaseUrl: string, next: string): string {
  const base = apiBaseUrl.replace(/\/$/, '')
  const resolved = new URL(next, `${base}/`)
  const configured = new URL(`${base}/`)
  if (resolved.origin !== configured.origin) {
    const rewritten = new URL(`${base}${resolved.pathname}`)
    rewritten.search = resolved.search
    return rewritten.toString()
  }
  return resolved.toString()
}

export function extractSunoNextLink(page: SunoPaginatedResponse<unknown>): string | null {
  const direct = page.next
  if (typeof direct === 'string' && direct.length > 0) return direct
  const nested = page.links?.next
  if (typeof nested === 'string' && nested.length > 0) return nested
  return null
}
