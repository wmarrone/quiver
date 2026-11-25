/**
 * Presenter timing literals. Confirmed by Mark on Nov 22, 2026.
 * waitingMs (how long a display may sit unconnected) was confirmed that day as two minutes.
 * The other limits were confirmed in spec v0.2.2 Q12.
 * Every machine takes the clock as an argument so these are testable without real waiting.
 */
export const PRESENTER_TIMERS = {
  /** AC-29: the wall shows a new screen within this long of the provider command. */
  commandLatencyMs: 1_000,
  /** AC-47, AC-57, AC-60: close and disconnect grace. */
  graceMs: 10_000,
  /** AC-59: reconnect limit while both windows still exist. */
  recoveryMs: 5 * 60_000,
  /** Spec section 6: Waiting returns to Not started when the display never connects. */
  waitingMs: 2 * 60_000,
  /** AC-54: paired with nothing shown. */
  pairedIdleMs: 15 * 60_000,
  /** AC-54: live with no provider activity. */
  inactivityMs: 60 * 60_000,
  /** AC-55: visible warning before the inactivity end. */
  inactivityWarningLeadMs: 2 * 60_000,
  /** How often the wall reports what it is actually showing (AC-21). Well inside the grace. */
  wallStateIntervalMs: 2_000,
  /** How often the provider tells the server it is still there. Server stale limit is 5 min. */
  serverHeartbeatMs: 60_000,
} as const
