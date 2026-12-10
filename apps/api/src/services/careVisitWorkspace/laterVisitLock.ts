import { resolveVisitCalendarDate } from '../cdr/visitAnchorDate'
import { isExcludedVisitStatus, normalizeVisitStatus } from '../cdr/visitStatus'
import { calendarDateInZone, resolveCivilTimeZone } from '../time/civilDate'

/**
 * Visit statuses that prove a same-day or today visit has actually taken place (FLO224P-7a).
 */
const TAKEN_PLACE_STATUSES: ReadonlySet<string> = new Set(['arrived', 'ready', 'completed'])

export interface LaterVisitCurrentContext {
  visitId: string
  visitAnchorAt: Date | null
  visitDate: string | null
  timeZone: string
}

export interface LaterVisitCandidate {
  visitId: string
  visitAnchorAt: Date | null
  visitDate: string | null
  status: string | null
}

function isCandidateLaterThanCurrent(
  current: LaterVisitCurrentContext,
  candidate: LaterVisitCandidate,
  candidateDate: string,
): boolean {
  if (candidateDate > current.visitDate!) return true
  if (candidateDate < current.visitDate!) return false
  if (candidate.visitAnchorAt == null || current.visitAnchorAt == null) return false
  return candidate.visitAnchorAt.getTime() > current.visitAnchorAt.getTime()
}

/**
 * Pure server-side rule for `hasLaterVisitTakenPlace` (FLO224P-7 + FLO224P-7a).
 *
 * - Fail-closed (`true`) if the current visit has no valid anchor timestamp or calendar date.
 * - `canceled`, `no_show`, `rescheduled`, and `draft` visits never lock.
 * - Future calendar dates (after clinic "today") never lock.
 * - Same calendar day as the current visit: locks iff start time is strictly later AND status
 *   is `arrived`, `ready`, or `completed`.
 * - Later calendar date that equals clinic "today": locks iff status is `arrived`, `ready`, or
 *   `completed` (not-yet-started `unconfirmed`/`confirmed` visits on the day never lock).
 * - Later calendar date strictly before clinic "today": R3 rule — locks unless excluded status.
 */
export function evaluateLaterVisitTakenPlace(
  current: LaterVisitCurrentContext,
  candidates: readonly LaterVisitCandidate[],
  now: Date = new Date(),
): boolean {
  if (
    current.visitDate == null ||
    current.visitAnchorAt == null ||
    Number.isNaN(current.visitAnchorAt.getTime())
  ) {
    return true
  }

  // Intentionally uses resolveCivilTimeZone (US-only civil-date allowlist -> CIVIL_FALLBACK_TIME_ZONE)
  // to stay aligned with visitAnchorDate and financial/KPI civil-date rules; presenter & launch
  // lookup use @quiver/types resolvePresenterTimeZone instead (accepts any Intl-valid IANA zone).
  const timeZone = resolveCivilTimeZone(current.timeZone)
  const todayClinicDate = calendarDateInZone(now, timeZone)

  for (const candidate of candidates) {
    if (candidate.visitId === current.visitId) continue
    if (isExcludedVisitStatus(candidate.status)) continue
    const status = normalizeVisitStatus(candidate.status)

    const candidateDate = resolveVisitCalendarDate(
      candidate.visitDate,
      candidate.visitAnchorAt,
      timeZone,
    )
    if (candidateDate == null) continue
    if (candidateDate > todayClinicDate) continue
    if (!isCandidateLaterThanCurrent(current, candidate, candidateDate)) continue

    const requiresExplicitArrival =
      candidateDate === current.visitDate || candidateDate === todayClinicDate
    if (requiresExplicitArrival) {
      if (TAKEN_PLACE_STATUSES.has(status)) return true
      continue
    }

    return true
  }

  return false
}
