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

const VISIT_PATH = /^\/patients\/(\d+)\/appointments\/(\d+)\/?$/
const PATIENT_PATH = /^\/patients\/(\d+)\/?$/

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

export type SunoPathIds = {
  sunoPatientId?: string
  appointmentId?: string
}

/** Pathname digits only. Do not scrape chart DOM. Do not put these in the panel. */
export function parseSunoPathIds(url: string): SunoPathIds {
  const parsed = parseAppUrl(url)
  if (!parsed) return {}
  const visit = parsed.pathname.match(VISIT_PATH)
  if (visit) return { sunoPatientId: visit[1], appointmentId: visit[2] }
  const patient = parsed.pathname.match(PATIENT_PATH)
  if (patient) return { sunoPatientId: patient[1] }
  return {}
}

export function classifyPage(url: string): PageClass {
  const parsed = parseAppUrl(url)
  if (!parsed) return 'unknown'
  const pathname = parsed.pathname
  if (pathname === '/login' || pathname.startsWith('/login/')) return 'login'
  if (pathname === '/scheduling' || pathname.startsWith('/scheduling/')) return 'scheduler'
  // Appointments before bare patient id.
  if (VISIT_PATH.test(pathname)) return 'visit_detail'
  if (PATIENT_PATH.test(pathname)) return 'patient_detail'
  return 'other'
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
