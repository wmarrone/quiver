import type { IdentitySignals, SessionSignals } from './types.js'

/**
 * Presence of login chrome only. Must not read field contents.
 * App chrome selectors wait on the live pass — stay false until then.
 */
export function mapSessionSignals(doc: Document): SessionSignals {
  const loginChromeVisible = doc.querySelector('input[type="password"]') !== null
  const appChromeVisible = false
  return { loginChromeVisible, appChromeVisible }
}

/**
 * H5 path A: isolated-world DOM / URL only. MAIN-world (B) is CLOSED
 * even though the SPA holds users/me in page memory — do not read it.
 * Return empty so identity is not_observed until visible DOM chrome exists.
 * Must not copy chart text.
 */
export function mapIdentitySignals(_doc: Document): IdentitySignals {
  return {}
}
