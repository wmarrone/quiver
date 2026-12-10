/**
 * Arrow Care presenter mode (QVR-213): DTOs and shared rules.
 *
 * A presenter session is one signed-in provider showing patient-safe Care screens to one patient
 * on a wall window. The server keeps only the shown-screens record and the audit; the wall window
 * never calls the API. Public handles are opaque slugs (AGENTS done bar 1).
 */

/** Why a session ended. The last three are written by the server only. */
export const CARE_PRESENTER_END_REASONS = [
  'provider_end',
  'provider_close',
  'wall_closed',
  'visit_change',
  'patient_change',
  'logout',
  'org_switch',
  'acting_as_change',
  'session_expired',
  'paired_idle_timeout',
  'inactivity_timeout',
  'disconnect_timeout',
  'pairing_timeout',
  'unplanned_close',
  'superseded',
  'unknown',
] as const

export type CarePresenterEndReason = (typeof CARE_PRESENTER_END_REASONS)[number]

/**
 * Problem `code` when the presenter session is gone.
 * The wall clears on this code. A missing visit uses a different 404 and does not.
 */
export const CARE_PRESENTER_SESSION_NOT_FOUND = 'presenter_session_not_found'

/**
 * Authoritative built-in QVR-213 test screen keys (BH268P-4).
 * The server derives test-screen status strictly from this list — never from the client's
 * `isTestScreen` flag. Parity with `TEST_SCREENS` in `@quiver/care-presenter` is locked in CI.
 */
export const CARE_PRESENTER_TEST_SCREEN_KEYS = [
  'test-a',
  'test-b',
  'test-c',
  'test-live',
  'test-display-check',
] as const

export type CarePresenterTestScreenKey = (typeof CARE_PRESENTER_TEST_SCREEN_KEYS)[number]

const CARE_PRESENTER_TEST_SCREEN_KEY_SET: ReadonlySet<string> = new Set(
  CARE_PRESENTER_TEST_SCREEN_KEYS,
)

export function isKnownCarePresenterTestScreenKey(screenKey: string): boolean {
  return CARE_PRESENTER_TEST_SCREEN_KEY_SET.has(screenKey)
}

/**
 * Problem `code` when a non-test Care presenter screen is refused because the Arrow Care rollout
 * gate is off (QVR-268, BH268P-4, Bob R2 #1). Clients ignore this refusal so live sessions stay up.
 */
export const CARE_PRESENTER_SCREEN_GATE_DISABLED = 'presenter_screen_gate_disabled'

/** Reasons the provider window may report. The server alone decides the remaining reasons. */
export const CARE_PRESENTER_CLIENT_END_REASONS = [
  'provider_end',
  'provider_close',
  'wall_closed',
  'visit_change',
  'patient_change',
  'logout',
  'org_switch',
  'acting_as_change',
  'session_expired',
  'paired_idle_timeout',
  'inactivity_timeout',
  'disconnect_timeout',
  'pairing_timeout',
] as const satisfies readonly CarePresenterEndReason[]

export type CarePresenterClientEndReason = (typeof CARE_PRESENTER_CLIENT_END_REASONS)[number]

/** Screen readiness (contract item C8). */
export const CARE_PRESENTER_READINESS = ['ready', 'not_ready', 'not_applicable'] as const
export type CarePresenterReadiness = (typeof CARE_PRESENTER_READINESS)[number]

export type CarePresenterSessionStatus = 'active' | 'suspended' | 'ended'

export interface CarePresenterVisitRef {
  slug: string
  scheduledAt: string | null
  /** `YYYY-MM-DD` in the visit location's time zone. */
  calendarDate: string | null
  /** Quiver appointment type key, used for the suggested order (contract item C10). */
  appointmentTypeKey: string | null
}

export interface CarePresenterSession {
  slug: string
  status: CarePresenterSessionStatus
  patientSlug: string
  visit: CarePresenterVisitRef
  presenter: { slug: string; displayName: string }
  /** The user being acted as when the session started. Null when it was not. */
  actingAs: { slug: string; displayName: string } | null
  startedAt: string
  endedAt: string | null
  endReason: CarePresenterEndReason | null
  /** Screen currently live (last shown, not yet hidden). Null while paired with nothing shown. */
  liveScreenKey: string | null
}

/** Right-patient label (AC-79). PHI: returned only on start and resume, never in audit details. */
export interface CarePresenterPatientLabel {
  givenName: string
  familyName: string
  dateOfBirth: string | null
}

export interface CarePresenterSessionWithLabel {
  session: CarePresenterSession
  /** Null when the session has already ended. */
  label: CarePresenterPatientLabel | null
}

export interface CarePresenterShownScreen {
  seq: number
  screenKey: string
  isTestScreen: boolean
  readiness: CarePresenterReadiness
  shownAt: string
  hiddenAt: string | null
  durationSeconds: number | null
}

export interface CarePresenterSessionRecord {
  session: CarePresenterSession
  screens: CarePresenterShownScreen[]
}

export interface CarePresenterSessionRecordsResponse {
  items: CarePresenterSessionRecord[]
}

/** Idle time before a server-side session that nobody is heartbeating is finalized as `unknown`. */
export const CARE_PRESENTER_STALE_AFTER_MS = 5 * 60 * 1000
/** Unplanned-close grace (AC-47). Mirrors the wall-side grace; confirmed by Mark, Nov 22, 2026. */
export const CARE_PRESENTER_CLOSE_GRACE_MS = 10 * 1000

/**
 * The zone used to judge a visit's calendar day when its location has none. The server's same-day
 * rule and the client's default visit pick both use it, so the two agree.
 */
export const CARE_PRESENTER_DEFAULT_TIME_ZONE = 'America/Chicago'

/** Calendar date (`YYYY-MM-DD`) of an instant in an IANA time zone. Null when the input is invalid. */
export function calendarDateInZone(iso: string, timeZone: string): string | null {
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return null
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(t))
  } catch {
    return null
  }
  const get = (type: string): string | undefined => parts.find((p) => p.type === type)?.value
  const y = get('year')
  const m = get('month')
  const d = get('day')
  if (y == null || m == null || d == null) return null
  return `${y}-${m}-${d}`
}

/**
 * Resolve an IANA time zone for presenter/launch same-day logic. Accepts any valid IANA zone
 * supported by Intl; falls back to `CARE_PRESENTER_DEFAULT_TIME_ZONE` on null, blank, or invalid.
 */
export function resolvePresenterTimeZone(timeZone: string | null | undefined): string {
  const trimmed = timeZone?.trim()
  if (trimmed != null && trimmed.length > 0) {
    if (calendarDateInZone('2026-01-01T00:00:00.000Z', trimmed) != null) {
      return trimmed
    }
  }
  return CARE_PRESENTER_DEFAULT_TIME_ZONE
}

/**
 * Single owner for converting an instant + raw location time zone into the presenter/launch
 * calendar date (`YYYY-MM-DD`) and resolved IANA time zone. Both `carePresenterService` and
 * `cdrLaunchLookupService` (via `isSameCalendarDayInZone`) use this helper so valid, null, and
 * invalid zones always agree.
 */
export function presenterCalendarDateInZone(
  iso: string,
  timeZone: string | null | undefined,
): { calendarDate: string | null; timeZone: string } {
  const resolvedZone = resolvePresenterTimeZone(timeZone)
  return {
    calendarDate: calendarDateInZone(iso, resolvedZone),
    timeZone: resolvedZone,
  }
}

/**
 * Check whether `visitIso` falls on the same local calendar day as `nowIso` in the resolved
 * presenter zone. Returns both the boolean decision and the exact resolved zone used.
 */
export function isSameCalendarDayInZone(
  visitIso: string,
  nowIso: string,
  timeZone: string | null | undefined,
): { sameDay: boolean; timeZone: string } {
  const visit = presenterCalendarDateInZone(visitIso, timeZone)
  const today = presenterCalendarDateInZone(nowIso, visit.timeZone)
  return {
    sameDay:
      visit.calendarDate != null &&
      today.calendarDate != null &&
      visit.calendarDate === today.calendarDate,
    timeZone: visit.timeZone,
  }
}

/**
 * AC-44: a visit continues the session only when it is the same patient on the same calendar day
 * as the visit the session started on. A missing date never continues (fail closed).
 */
export function isSameDayContinuation(input: {
  currentPatientSlug: string
  nextPatientSlug: string
  currentCalendarDate: string | null
  nextCalendarDate: string | null
}): boolean {
  if (input.currentPatientSlug !== input.nextPatientSlug) return false
  if (input.currentCalendarDate == null || input.nextCalendarDate == null) return false
  return input.currentCalendarDate === input.nextCalendarDate
}
