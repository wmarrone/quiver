import { ACTIVE_DATABASE_VISIT_STATUSES } from './vcpPlannerActiveDatabaseActuals'

export const NEW_PATIENT_TIME_ON_DAYS = 90

/** HAID sale follow-up window for tested-not-sold (TNS) opportunities. */
export const TNS_SALE_FOLLOW_UP_MONTHS = 1

/** Provider visits with a resolvable patient encounter time. */
export const VISIT_TIME_ELIGIBLE_STATUSES = ACTIVE_DATABASE_VISIT_STATUSES

/**
 * Resolved visit length in minutes: scheduled slot length → appointment-type default.
 * Returns NULL when no positive duration can be resolved.
 *
 * Intentionally does NOT use `started_at` / `ended_at`. Those are Suno status-timeline
 * stamps (Arrived → Completed), not encounter clock times; Completed is often set hours
 * or days after the patient leaves, producing unusable spans. Revisit actual-time
 * hydration once operational close-out hygiene improves.
 */
export const VISIT_DURATION_MINUTES_SQL = `
  (
    COALESCE(
      NULLIF(
        CASE
          WHEN visit.scheduled_at IS NOT NULL AND visit.scheduled_end_at IS NOT NULL
          THEN TIMESTAMPDIFF(SECOND, visit.scheduled_at, visit.scheduled_end_at)
        END,
        0
      ),
      apt.default_duration_seconds
    ) / 60.0
  )
`

export function sqlVisitTimeEligibleStatuses(): string {
  return VISIT_TIME_ELIGIBLE_STATUSES.map((s) => `'${s}'`).join(', ')
}
