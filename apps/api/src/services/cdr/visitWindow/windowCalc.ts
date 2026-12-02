import {
  chicagoTodayBoundsUtc,
  chicagoWallParts,
  isChicagoWeekday,
  WEEKDAY_OPEN_HOUR,
} from '../sunoFeed/chicagoWeekdayHours'
import {
  CATCH_UP_WINDOW_MINUTES,
  DEFAULT_VISIT_DURATION_MS,
  TIER1_AFTER_MS,
  TIER1_BEFORE_MS,
  TIER2_AFTER_MS,
  TIER2_BEFORE_MS,
  type VisitWindowTrigger,
} from './constants'

export type RosterVisitRow = {
  orgId: number
  scheduledAt: Date
  scheduledEndAt: Date | null
  defaultDurationSeconds: number | null
}

export type OrgVisitWindowState = {
  hasOpenTier2: boolean
  hasOpenTier1: boolean
  trigger: VisitWindowTrigger | null
  earliestTodayVisitMs: number | null
  earliestOpenTier1VisitMs: number | null
}

/**
 * Effective visit end instant (AC-09):
 * 1. `scheduledEndAt` when non-null and >= `scheduledAt`
 * 2. `scheduledAt + defaultDurationSeconds * 1000` when positive
 * 3. `scheduledAt + 60 min` fallback
 */
export function resolveVisitEnd(
  visit: Pick<RosterVisitRow, 'scheduledAt' | 'scheduledEndAt' | 'defaultDurationSeconds'>,
): Date {
  const startMs = visit.scheduledAt.getTime()
  if (visit.scheduledEndAt != null && visit.scheduledEndAt.getTime() >= startMs) {
    return visit.scheduledEndAt
  }
  if (visit.defaultDurationSeconds != null && visit.defaultDurationSeconds > 0) {
    return new Date(startMs + visit.defaultDurationSeconds * 1000)
  }
  return new Date(startMs + DEFAULT_VISIT_DURATION_MS)
}

export function isTier2WindowOpen(
  visit: Pick<RosterVisitRow, 'scheduledAt' | 'scheduledEndAt' | 'defaultDurationSeconds'>,
  nowMs: number,
): boolean {
  const startMs = visit.scheduledAt.getTime()
  const endMs = resolveVisitEnd(visit).getTime()
  return nowMs >= startMs - TIER2_BEFORE_MS && nowMs <= endMs + TIER2_AFTER_MS
}

export function isTier1WindowOpen(
  visit: Pick<RosterVisitRow, 'scheduledAt' | 'scheduledEndAt' | 'defaultDurationSeconds'>,
  nowMs: number,
): boolean {
  const startMs = visit.scheduledAt.getTime()
  const endMs = resolveVisitEnd(visit).getTime()
  return nowMs >= startMs - TIER1_BEFORE_MS && nowMs <= endMs + TIER1_AFTER_MS
}

/** Mon–Fri [06:00, 06:10) America/Chicago wall time (never Sat/Sun, never UTC). */
export function isWeekdayCatchUpOpenWindow(now: Date): boolean {
  const wall = chicagoWallParts(now)
  return (
    isChicagoWeekday(wall.weekday) &&
    wall.hour === WEEKDAY_OPEN_HOUR &&
    wall.minute < CATCH_UP_WINDOW_MINUTES
  )
}

export function evaluateOrgVisitWindowState(
  visits: readonly RosterVisitRow[],
  now: Date,
  catchUpOpen: boolean,
): OrgVisitWindowState {
  const nowMs = now.getTime()
  const todayBounds = catchUpOpen ? chicagoTodayBoundsUtc(now) : null
  const todayStartMs = todayBounds?.startUtc.getTime() ?? 0
  const todayEndMs = todayBounds?.endUtc.getTime() ?? 0

  let hasOpenTier2 = false
  let hasOpenTier1 = false
  let earliestTodayVisitMs: number | null = null
  let earliestOpenTier1VisitMs: number | null = null

  for (const visit of visits) {
    const tier2 = isTier2WindowOpen(visit, nowMs)
    const tier1 = tier2 || isTier1WindowOpen(visit, nowMs)
    if (tier2) hasOpenTier2 = true
    if (tier1) {
      hasOpenTier1 = true
      const startMs = visit.scheduledAt.getTime()
      if (earliestOpenTier1VisitMs == null || startMs < earliestOpenTier1VisitMs) {
        earliestOpenTier1VisitMs = startMs
      }
      if (todayBounds != null && startMs >= todayStartMs && startMs < todayEndMs) {
        if (earliestTodayVisitMs == null || startMs < earliestTodayVisitMs) {
          earliestTodayVisitMs = startMs
        }
      }
    }
  }

  const trigger: VisitWindowTrigger | null = hasOpenTier2
    ? 'tier2'
    : catchUpOpen && hasOpenTier1
      ? 'catch_up'
      : null

  return {
    hasOpenTier2,
    hasOpenTier1,
    trigger,
    earliestTodayVisitMs,
    earliestOpenTier1VisitMs,
  }
}
