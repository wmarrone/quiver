export const TIER2_BEFORE_MS = 2 * 60 * 60 * 1000
export const TIER2_AFTER_MS = 2 * 60 * 60 * 1000
export const TIER1_BEFORE_MS = 36 * 60 * 60 * 1000
export const TIER1_AFTER_MS = 36 * 60 * 60 * 1000
export const DEFAULT_VISIT_DURATION_MS = 60 * 60 * 1000

/** Weekday 06:00–06:10 America/Chicago wall-time catch-up window. */
export const CATCH_UP_WINDOW_MINUTES = 10

/** Total tick budget strictly below the 5-minute EventBridge cadence. */
export const VISIT_WINDOW_RUN_BUDGET_MS = 240_000
/** Stop launching new practices when less than 15s remain in the tick budget. */
export const VISIT_WINDOW_LAUNCH_RESERVE_MS = 15_000

/** Single-tick lock TTL and renewal cadence on `cdr_visit_window_tick_lease id=1`. */
export const VISIT_WINDOW_TICK_LEASE_MS = 5 * 60 * 1000
export const VISIT_WINDOW_TICK_LEASE_RENEW_MS = 30_000
/** Cap tick-lock renewals past budget + 30s grace so a hung task stops renewing (RD247P-9). */
export const VISIT_WINDOW_TICK_LEASE_RENEW_GRACE_MS = 30_000
export const VISIT_WINDOW_TICK_LEASE_RENEW_CAP_MS =
  VISIT_WINDOW_RUN_BUDGET_MS + VISIT_WINDOW_TICK_LEASE_RENEW_GRACE_MS
/** Hard-exit watchdog past budget + 45s grace so a hung task terminates cleanly (RD247P-9). */
export const VISIT_WINDOW_HARD_EXIT_GRACE_MS = 45_000
export const VISIT_WINDOW_HARD_EXIT_WATCHDOG_MS =
  VISIT_WINDOW_RUN_BUDGET_MS + VISIT_WINDOW_HARD_EXIT_GRACE_MS

/** Background per-org lease renewal interval (matches 30s harvest heartbeat). */
export const VISIT_WINDOW_ORG_LEASE_RENEW_MS = 30_000

/** Narrow scheduled-active window: running or started within the last 5 minutes. */
export const SCHEDULED_ACTIVE_WINDOW_MS = 5 * 60 * 1000

/** Roster SQL lookback windows (24h max visit duration + after-window margin). */
export const ROSTER_LOOKBACK_NON_CATCHUP_MS = 26 * 60 * 60 * 1000
export const ROSTER_LOOKBACK_CATCHUP_MS = 60 * 60 * 60 * 1000

/** Emit quiet non-paging log after 3 consecutive ticks with time-budget cutoffs (BH247P-2). */
export const REPEATED_TIME_BUDGET_CONSECUTIVE_TICKS = 3

/** Isolated log prefix so visit-window skips never pollute 30-min skip metrics (Flo P-3). */
export const VISIT_WINDOW_LOG_PREFIX = '[cdr-visit-window]'

export type VisitWindowTrigger = 'tier2' | 'catch_up'

export type VisitWindowSkipReason =
  | 'scheduled-active'
  | 'scheduled-priority'
  | 'already-running'
  | 'concurrency-cap'
  | 'pending-import'
  | 'full-lease-needed'
  | 'already-caught-up'
  | 'time-budget'
