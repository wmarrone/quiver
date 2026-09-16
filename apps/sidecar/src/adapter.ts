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
 * Staff / practice landmarks wait on the live pass. Return empty so identity is not_observed.
 * Must not copy chart text.
 */
export function mapIdentitySignals(_doc: Document): IdentitySignals {
  return {}
}
