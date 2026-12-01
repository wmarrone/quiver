import { SUNO_APP_ORIGIN, SUNO_PATH_PREFIX } from './runtimeConfig.js'
import type {
  ClassifiedRoute,
  IdentitySignals,
  IdentityView,
  RouteParams,
  SessionClass,
  SessionSignals,
} from './types.js'

export const APP_ORIGIN = SUNO_APP_ORIGIN
export const APP_PATH_PREFIX = SUNO_PATH_PREFIX

function normalizePathPrefix(prefix: string): string {
  if (!prefix) return ''
  const withLead = prefix.startsWith('/') ? prefix : `/${prefix}`
  return withLead.endsWith('/') ? withLead : `${withLead}/`
}

export function stripAppPathPrefix(
  pathname: string,
  expectedPathPrefix = APP_PATH_PREFIX,
): string | null {
  const prefix = normalizePathPrefix(expectedPathPrefix)
  if (prefix.length === 0) return pathname
  const bare = prefix.slice(0, -1)
  if (pathname === bare) return '/'
  if (pathname.startsWith(prefix)) return `/${pathname.slice(prefix.length)}`
  return null
}

export function classifyOrigin(
  url: string,
  expectedOrigin = APP_ORIGIN,
  expectedPathPrefix = APP_PATH_PREFIX,
): { ok: boolean; reason: string } {
  try {
    const parsed = new URL(url)
    if (parsed.origin !== expectedOrigin) return { ok: false, reason: 'not app origin' }
    if (stripAppPathPrefix(parsed.pathname, expectedPathPrefix) === null) {
      return { ok: false, reason: 'outside app path prefix' }
    }
    return { ok: true, reason: 'app origin' }
  } catch {
    return { ok: false, reason: 'invalid url' }
  }
}

/** Resolve a full URL or an in-origin pathname against the build's Suno origin and path prefix. */
export function parseAppUrl(
  url: string,
  expectedOrigin = APP_ORIGIN,
  expectedPathPrefix = APP_PATH_PREFIX,
): URL | null {
  try {
    const parsed = new URL(url, expectedOrigin)
    if (parsed.origin !== expectedOrigin) return null
    if (stripAppPathPrefix(parsed.pathname, expectedPathPrefix) === null) return null
    return parsed
  } catch {
    return null
  }
}

export function appRelativePathname(
  url: string,
  expectedOrigin = APP_ORIGIN,
  expectedPathPrefix = APP_PATH_PREFIX,
): string | null {
  const parsed = parseAppUrl(url, expectedOrigin, expectedPathPrefix)
  if (!parsed) return null
  return stripAppPathPrefix(parsed.pathname, expectedPathPrefix)
}

export function isLoginPath(
  url: string,
  expectedOrigin = APP_ORIGIN,
  expectedPathPrefix = APP_PATH_PREFIX,
): boolean {
  const pathname = appRelativePathname(url, expectedOrigin, expectedPathPrefix)
  if (!pathname) return false
  return pathname === '/login' || pathname.startsWith('/login/')
}

export function classifySession(
  url: string,
  signals: SessionSignals,
  expectedOrigin = APP_ORIGIN,
  expectedPathPrefix = APP_PATH_PREFIX,
): SessionClass {
  if (!classifyOrigin(url, expectedOrigin, expectedPathPrefix).ok) return 'unknown'
  if (isLoginPath(url, expectedOrigin, expectedPathPrefix) || signals.loginChromeVisible) {
    return 'signed_out'
  }
  if (signals.appChromeVisible) return 'signed_in'
  return 'unknown'
}

const DIGIT = /^\d+$/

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
export function classifyRoute(
  url: string,
  expectedOrigin = APP_ORIGIN,
  expectedPathPrefix = APP_PATH_PREFIX,
): ClassifiedRoute | null {
  const relPath = appRelativePathname(url, expectedOrigin, expectedPathPrefix)
  if (relPath === null) return null
  const pathname = stripTrailingSlash(relPath)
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
