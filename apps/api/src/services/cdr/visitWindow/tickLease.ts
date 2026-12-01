import type { DataSource } from 'typeorm'
import { CdrVisitWindowTickLease } from '../../../entities/CdrVisitWindowTickLease'
import {
  VISIT_WINDOW_HARD_EXIT_WATCHDOG_MS,
  VISIT_WINDOW_LOG_PREFIX,
  VISIT_WINDOW_TICK_LEASE_MS,
  VISIT_WINDOW_TICK_LEASE_RENEW_CAP_MS,
  VISIT_WINDOW_TICK_LEASE_RENEW_MS,
} from './constants'

export const VISIT_WINDOW_TICK_LEASE_ID = 1

export async function acquireVisitWindowTickLease(
  dataSource: DataSource,
  holder: string,
  now: Date,
  leaseMs: number = VISIT_WINDOW_TICK_LEASE_MS,
): Promise<boolean> {
  return dataSource.transaction(async (manager) => {
    const repo = manager.getRepository(CdrVisitWindowTickLease)
    const row = await repo.findOne({
      where: { id: VISIT_WINDOW_TICK_LEASE_ID },
      lock: { mode: 'pessimistic_write' },
    })
    if (row == null) {
      throw new Error('cdr_visit_window_tick_lease id=1 is missing; run migrations')
    }
    if (row.expiresAt.getTime() > now.getTime()) {
      return false
    }
    row.holder = holder
    row.acquiredAt = now
    row.expiresAt = new Date(now.getTime() + leaseMs)
    await repo.save(row)
    return true
  })
}

export async function renewVisitWindowTickLease(
  dataSource: DataSource,
  holder: string,
  now: Date,
  leaseMs: number = VISIT_WINDOW_TICK_LEASE_MS,
): Promise<boolean> {
  const result = await dataSource
    .createQueryBuilder()
    .update(CdrVisitWindowTickLease)
    .set({ expiresAt: new Date(now.getTime() + leaseMs) })
    .where('id = :id AND holder = :holder', { id: VISIT_WINDOW_TICK_LEASE_ID, holder })
    .execute()
  return (result.affected ?? 0) > 0
}

export async function releaseVisitWindowTickLease(
  dataSource: DataSource,
  holder: string,
): Promise<void> {
  await dataSource
    .createQueryBuilder()
    .update(CdrVisitWindowTickLease)
    .set({ holder: '', expiresAt: new Date(0) })
    .where('id = :id AND holder = :holder', { id: VISIT_WINDOW_TICK_LEASE_ID, holder })
    .execute()
}

/**
 * Keeps the single-tick lock alive up to `renewCapMs` (budget + 30s grace) and triggers
 * `onHardExit` past `hardExitWatchdogMs` (budget + 45s grace) so a hung task stops
 * renewing `id=1` and exits instead of masking a hang behind busy heartbeats (RD247P-9).
 */
export function startTickLeaseGuard(opts: {
  dataSource: DataSource
  holder: string
  startedAtMs: number
  nowFn: () => Date
  leaseMs?: number
  renewMs?: number
  renewCapMs?: number
  hardExitWatchdogMs?: number
  onHardExit?: () => void
}): { stop: () => void } {
  const leaseMs = opts.leaseMs ?? VISIT_WINDOW_TICK_LEASE_MS
  const renewMs = opts.renewMs ?? VISIT_WINDOW_TICK_LEASE_RENEW_MS
  const renewCapMs = opts.renewCapMs ?? VISIT_WINDOW_TICK_LEASE_RENEW_CAP_MS
  const hardExitWatchdogMs = opts.hardExitWatchdogMs ?? VISIT_WINDOW_HARD_EXIT_WATCHDOG_MS
  let stopped = false

  const renewTimer = setInterval(() => {
    if (stopped) return
    const now = opts.nowFn()
    if (now.getTime() - opts.startedAtMs >= renewCapMs) {
      clearInterval(renewTimer)
      return
    }
    void renewVisitWindowTickLease(opts.dataSource, opts.holder, now, leaseMs).catch((err) => {
      console.error(`${VISIT_WINDOW_LOG_PREFIX} tick-lease-renew-error`, err)
    })
  }, renewMs)

  const watchdogTimer =
    opts.onHardExit != null
      ? setTimeout(() => {
          if (stopped) return
          clearInterval(renewTimer)
          opts.onHardExit?.()
        }, hardExitWatchdogMs)
      : null

  return {
    stop: () => {
      stopped = true
      clearInterval(renewTimer)
      if (watchdogTimer != null) clearTimeout(watchdogTimer)
    },
  }
}
