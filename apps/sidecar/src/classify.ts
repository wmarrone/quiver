import type {
  IdentitySignals,
  IdentityView,
  PageClass,
  SessionClass,
  SessionSignals,
} from './types.js'

export const APP_ORIGIN = 'https://app.suno.tech'

export function classifyOrigin(url: string): { ok: boolean; reason: string } {
  try {
    const { origin } = new URL(url)
    if (origin === APP_ORIGIN) return { ok: true, reason: 'app origin' }
    return { ok: false, reason: 'not app origin' }
  } catch {
    return { ok: false, reason: 'invalid url' }
  }
}

export function isLoginPath(url: string): boolean {
  try {
    const { pathname } = new URL(url)
    return pathname === '/login' || pathname.startsWith('/login/')
  } catch {
    return false
  }
}

export function classifySession(url: string, signals: SessionSignals): SessionClass {
  if (!classifyOrigin(url).ok) return 'unknown'
  if (isLoginPath(url) || signals.loginChromeVisible) return 'signed_out'
  if (signals.appChromeVisible) return 'signed_in'
  return 'unknown'
}

function pathnameOf(url: string): string | null {
  try {
    return new URL(url).pathname
  } catch {
    return null
  }
}

export function classifyPage(url: string): PageClass {
  if (!classifyOrigin(url).ok) return 'unknown'
  if (isLoginPath(url)) return 'login'
  const pathname = pathnameOf(url)
  if (!pathname) return 'unknown'
  if (pathname === '/scheduling' || pathname.startsWith('/scheduling/')) return 'scheduler'
  // /home, /patients (list), /medical-scribes, and any other in-origin path
  // we have not fingerprinted as a chart/visit. Do not emit patient_detail
  // or visit_detail from a list URL.
  return 'other'
}

export function extractIdentity(signals: IdentitySignals): IdentityView {
  const staff = signals.staff?.trim()
  const practice = signals.practice?.trim()
  if (!staff || !practice) return { kind: 'not_observed' }
  return { kind: 'observed', staff, practice }
}
