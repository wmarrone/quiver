import type {
  ClassifiedRoute,
  IdentitySignals,
  IdentityView,
  RouteParams,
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

const DIGIT = /^\d+$/

/** Resolve a full URL or an in-origin pathname against the locked app origin. */
export function parseAppUrl(url: string): URL | null {
  try {
    const parsed = new URL(url, APP_ORIGIN)
    if (parsed.origin !== APP_ORIGIN) return null
    return parsed
  } catch {
    return null
  }
}

function stripTrailingSlash(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) return pathname.slice(0, -1)
  return pathname
}

function isSection(pathname: string, section: string): boolean {
  return pathname === section || pathname.startsWith(`${section}/`)
}

/** Drop one trailing plural s. Leave `ss` and single-letter words alone. */
function singular(word: string): string {
  if (word.length > 2 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
  return word
}

/** Any word followed by digits names that id. Digits and empty segments do not. */
function paramName(segment: string | undefined): string | undefined {
  if (!segment || DIGIT.test(segment)) return undefined
  const parts = segment.split('-').filter((part) => part.length > 0)
  if (parts.length === 0) return undefined
  const last = parts.length - 1
  parts[last] = singular(parts[last] ?? '')
  const camel = parts
    .map((part, index) => (index === 0 ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join('')
  if (!camel) return undefined
  return `${camel}Id`
}

/** Path template plus params. A digit after a word is `:nameId`. Any other digit is `:id`. */
export function classifyRoute(url: string): ClassifiedRoute | null {
  const parsed = parseAppUrl(url)
  if (!parsed) return null
  const pathname = stripTrailingSlash(parsed.pathname)
  if (isSection(pathname, '/login')) return { route: '/login', params: {} }
  if (isSection(pathname, '/scheduling')) return { route: '/scheduling', params: {} }
  return routeFromSegments(pathname)
}

function routeFromSegments(pathname: string): ClassifiedRoute {
  const segments = pathname.split('/').filter((segment) => segment.length > 0)
  const params: RouteParams = {}
  const rendered: string[] = []
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index] ?? ''
    const param = paramName(index > 0 ? segments[index - 1] : undefined)
    if (!DIGIT.test(segment)) {
      rendered.push(segment)
      continue
    }
    if (param) {
      params[param] = segment
      rendered.push(`:${param}`)
      continue
    }
    rendered.push(':id')
  }
  return { route: `/${rendered.join('/')}`, params }
}

export function extractIdentity(signals: IdentitySignals): IdentityView {
  const practice = signals.practice?.trim() || ''
  const practiceId = signals.practiceId?.trim() || undefined
  const clinicId = signals.clinicId?.trim() || undefined
  const staff = signals.staff?.trim() || ''
  const staffId = signals.staffId?.trim() || undefined
  const staffEmail = signals.staffEmail?.trim() || undefined
  const hasPractice = Boolean(practice || practiceId)
  const hasStaff = Boolean(staff || staffId || staffEmail)
  if (hasStaff && hasPractice) {
    return {
      kind: 'observed',
      staff: staff || staffId || staffEmail || '',
      staffId,
      staffEmail,
      practice: practice || practiceId || '',
      practiceId,
      clinicId,
    }
  }
  if (hasPractice) {
    return {
      kind: 'practice_only',
      practice: practice || practiceId || '',
      practiceId,
      clinicId,
    }
  }
  return { kind: 'not_observed' }
}
