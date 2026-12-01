import { APP_ORIGIN, APP_PATH_PREFIX, stripAppPathPrefix } from './classify.js'
import {
  mapSelectedClinic,
  readSelectedClinicRaw,
  selectedClinicStorage,
} from './selectedClinic.js'
import type { IdentitySignals, SessionSignals } from './types.js'
import { composeIdentitySignals } from './usersMe.js'

function hrefPathname(href: string): string | null {
  try {
    const parsed = new URL(href, APP_ORIGIN)
    if (parsed.origin !== APP_ORIGIN) return null
    const stripped = stripAppPathPrefix(parsed.pathname, APP_PATH_PREFIX)
    return stripped ?? parsed.pathname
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
 * Ask A: named selectedClinic helper only. Ask B: staff from MAIN
 * bridge payload (already mapped). Do not scrape list/chart.
 */
export function mapIdentitySignals(
  _doc: Document,
  storage: Pick<Storage, 'getItem'> = selectedClinicStorage(),
  staffFromMain: IdentitySignals = {},
): IdentitySignals {
  const fromClinic = mapSelectedClinic(readSelectedClinicRaw(storage))
  return composeIdentitySignals(fromClinic, staffFromMain)
}
