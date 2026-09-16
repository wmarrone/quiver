import { APP_ORIGIN } from './classify.js'
import type { IdentitySignals, SessionSignals } from './types.js'

function hrefPathname(href: string): string | null {
  try {
    return new URL(href, APP_ORIGIN).pathname
  } catch {
    return null
  }
}

function normalizePath(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) return pathname.slice(0, -1)
  return pathname
}

function isSignedInNavPath(pathname: string): boolean {
  const path = normalizePath(pathname)
  return path === '/scheduling' || path === '/patients'
}

function hasSignedInNav(doc: Document): boolean {
  const anchors = doc.querySelectorAll('a[href]')
  for (const node of anchors) {
    const href = node.getAttribute('href')
    if (!href) continue
    const pathname = hrefPathname(href)
    if (pathname && isSignedInNavPath(pathname)) return true
  }
  return false
}

/**
 * Presence of chrome only. Observe-only (Mark): do not click, fill, or
 * submit. Must not read input field contents.
 * App chrome: shell <a href> to /scheduling or /patients (Ford box live pass).
 * Do not key off a staff name string.
 */
export function mapSessionSignals(doc: Document): SessionSignals {
  const loginChromeVisible = doc.querySelector('input[type="password"]') !== null
  const appChromeVisible = hasSignedInNav(doc)
  return { loginChromeVisible, appChromeVisible }
}

/**
 * H5 path A: isolated-world DOM / URL only. MAIN-world (B) is CLOSED.
 * Mark: account menu paints display name + practice header, no email
 * or staff id. No PHI-safe structural selector recorded. Do not scrape
 * list/chart. Join keys need a Blackhat MAIN allowlist or Increment-002.
 * Empty → not_observed.
 */
export function mapIdentitySignals(_doc: Document): IdentitySignals {
  return {}
}
