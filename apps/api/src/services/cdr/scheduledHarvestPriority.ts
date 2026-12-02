import type { DataSource } from 'typeorm'
import { CdrIngestAcquireLatch } from '../../entities/CdrIngestAcquireLatch'
import {
  acquireOrgIngestLease,
  INGEST_ACQUIRE_LATCH_ID,
  type AcquireOrgIngestLeaseResult,
  type OrgIngestLeaseClass,
  type ScheduledHarvestCaps,
} from './orgIngestLease'

export const SCHEDULED_PRIORITY_GATE_TTL_MS = 30_000
export const SCHEDULED_PRIORITY_WAIT_MS = 270_000
export const SCHEDULED_PRIORITY_POLL_MS = 1_000

export async function isScheduledPriorityActive(
  dataSource: DataSource,
  now: Date = new Date(),
): Promise<boolean> {
  const latch = await dataSource.getRepository(CdrIngestAcquireLatch).findOne({
    where: { id: INGEST_ACQUIRE_LATCH_ID },
  })
  return (
    latch?.scheduledPriorityExpiresAt != null &&
    latch.scheduledPriorityExpiresAt.getTime() > now.getTime()
  )
}

async function setScheduledPriorityGate(
  dataSource: DataSource,
  holder: string,
  now: Date,
  ttlMs: number,
): Promise<void> {
  await dataSource.transaction(async (manager) => {
    const repo = manager.getRepository(CdrIngestAcquireLatch)
    const latch = await repo.findOne({
      where: { id: INGEST_ACQUIRE_LATCH_ID },
      lock: { mode: 'pessimistic_write' },
    })
    if (latch == null) {
      throw new Error('cdr_ingest_acquire_latch id=1 is missing; run migrations')
    }
    await repo.update(
      { id: INGEST_ACQUIRE_LATCH_ID },
      {
        scheduledPriorityHolder: holder,
        scheduledPriorityExpiresAt: new Date(now.getTime() + ttlMs),
      },
    )
  })
}

async function refreshScheduledPriorityGate(
  dataSource: DataSource,
  holder: string,
  now: Date,
  ttlMs: number,
): Promise<void> {
  await dataSource
    .getRepository(CdrIngestAcquireLatch)
    .update(
      { id: INGEST_ACQUIRE_LATCH_ID, scheduledPriorityHolder: holder },
      { scheduledPriorityExpiresAt: new Date(now.getTime() + ttlMs) },
    )
}

async function clearScheduledPriorityGate(dataSource: DataSource, holder: string): Promise<void> {
  await dataSource
    .getRepository(CdrIngestAcquireLatch)
    .update(
      { id: INGEST_ACQUIRE_LATCH_ID, scheduledPriorityHolder: holder },
      { scheduledPriorityHolder: null, scheduledPriorityExpiresAt: null },
    )
}

export async function withScheduledHarvestPriority<T>(
  dataSource: DataSource,
  holder: string,
  fn: () => Promise<T>,
  opts: { now?: () => Date; ttlMs?: number } = {},
): Promise<T> {
  const nowFn = opts.now ?? (() => new Date())
  const ttlMs = opts.ttlMs ?? SCHEDULED_PRIORITY_GATE_TTL_MS
  await setScheduledPriorityGate(dataSource, holder, nowFn(), ttlMs)
  try {
    return await fn()
  } finally {
    await clearScheduledPriorityGate(dataSource, holder)
  }
}

function sleepForPriorityPoll(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Scheduled-harvest acquire with bounded wait when blocked by in-flight visit-window runs
 * (`concurrency-cap` or same-org `already-running`). Returns immediately with zero wait when
 * blocked only by scheduled/attended runs; returns the original skip reason if `waitMs` expires.
 */
export async function acquireScheduledOrgIngestLeaseWithWait(
  dataSource: DataSource,
  opts: {
    orgId: number
    holder: string
    class: OrgIngestLeaseClass
    countTowardCap: boolean
    caps: ScheduledHarvestCaps
    nowFn?: () => Date
    waitMs?: number
    pollMs?: number
    priorityTtlMs?: number
    signal?: AbortSignal
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  },
): Promise<AcquireOrgIngestLeaseResult> {
  const nowFn = opts.nowFn ?? (() => new Date())
  const waitMs = opts.waitMs ?? SCHEDULED_PRIORITY_WAIT_MS
  const pollMs = opts.pollMs ?? SCHEDULED_PRIORITY_POLL_MS
  const priorityTtlMs = opts.priorityTtlMs ?? SCHEDULED_PRIORITY_GATE_TTL_MS
  const sleepFn = opts.sleep ?? sleepForPriorityPoll
  const deadlineMs = nowFn().getTime() + waitMs

  for (;;) {
    const result = await acquireOrgIngestLease(dataSource, {
      orgId: opts.orgId,
      holder: opts.holder,
      class: opts.class,
      countTowardCap: opts.countTowardCap,
      caps: opts.caps,
      now: nowFn(),
    })
    const waitable =
      !result.ok &&
      result.blockedByVisitWindow === true &&
      (result.reason === 'concurrency-cap' || result.reason === 'already-running')
    if (!waitable) return result

    const remainingMs = deadlineMs - nowFn().getTime()
    if (remainingMs <= 0 || opts.signal?.aborted) return result

    await refreshScheduledPriorityGate(dataSource, opts.holder, nowFn(), priorityTtlMs)
    await sleepFn(Math.min(pollMs, remainingMs), opts.signal)
    if (opts.signal?.aborted) return result
  }
}
