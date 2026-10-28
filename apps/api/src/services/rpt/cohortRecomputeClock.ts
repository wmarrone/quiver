import type { DataSource } from 'typeorm'

/** Pending window covers the 30-minute queue cadence plus time to start. */
export const COHORT_RECOMPUTE_PENDING_TTL_MS = 45 * 60 * 1000

/** A live writer renews this. A dead holder frees the org within five minutes. */
export const COHORT_RECOMPUTE_RUNNING_TTL_MS = 5 * 60 * 1000

export const COHORT_RECOMPUTE_LOCK_RENEW_MS = 60 * 1000

/** Running TTL minus one renew interval. A thrown renew is lost after this. */
export const COHORT_RECOMPUTE_RENEW_LOST_AFTER_MS =
  COHORT_RECOMPUTE_RUNNING_TTL_MS - COHORT_RECOMPUTE_LOCK_RENEW_MS

export type CohortRenewScheduler = (fn: () => void, intervalMs: number) => () => void

const defaultScheduler: CohortRenewScheduler = (fn, intervalMs) => {
  const timer = setInterval(fn, intervalMs)
  timer.unref()
  return () => clearInterval(timer)
}

let clock: (() => Date) | null = null
let scheduler: CohortRenewScheduler = defaultScheduler

/**
 * Production SQL uses the database clock. Tests set this so lock statements
 * bind the same instant in place of NOW(3).
 */
export function cohortRecomputeNow(): Date | null {
  return clock == null ? null : clock()
}

export function scheduleCohortRenew(fn: () => void, intervalMs: number): () => void {
  return scheduler(fn, intervalMs)
}

export function setCohortRecomputeClockForTests(next: (() => Date) | null): void {
  clock = next
}

export function setCohortRenewSchedulerForTests(next: CohortRenewScheduler | null): void {
  scheduler = next ?? defaultScheduler
}

export function instantMs(): number {
  return (clock == null ? new Date() : clock()).getTime()
}

/** One app-side instant. Tests bind the injected clock. Production reads NOW(3). */
export async function cohortRecomputeInstant(dataSource: DataSource): Promise<Date> {
  const injected = cohortRecomputeNow()
  if (injected != null) return injected
  const rows = (await dataSource.query('SELECT NOW(3) AS now')) as Array<{ now: Date | string }>
  const value = rows[0]?.now
  if (value == null) throw new Error('Database clock is unavailable')
  return value instanceof Date ? value : new Date(value)
}
