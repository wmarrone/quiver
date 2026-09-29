/**
 * https, no userinfo, no non-default port, host exact-match.
 * An empty allowlist matches nothing.
 */
export function allowlistedHttpsUrl(raw: string, hosts: readonly string[]): URL | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') {
    return null
  }
  if (url.username.length > 0 || url.password.length > 0) {
    return null
  }
  if (url.port !== '' && url.port !== '443') {
    return null
  }
  const host = url.hostname.toLowerCase()
  const allowed = hosts.some((entry) => entry.toLowerCase() === host)
  if (!allowed) {
    return null
  }
  return url
}

const PORTAL_APPROVE_PATH = '/ManageAppConnections/Approve'

/** Portal redirect: exact https host, and the path HIMSA uses for app approval. */
export function allowlistedPortalUrl(raw: string, hosts: readonly string[]): URL | null {
  const url = allowlistedHttpsUrl(raw, hosts)
  if (url == null) {
    return null
  }
  if (!url.pathname.startsWith(PORTAL_APPROVE_PATH)) {
    return null
  }
  return url
}
