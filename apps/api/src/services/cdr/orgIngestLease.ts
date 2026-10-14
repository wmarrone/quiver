import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import { CdrIngestAcquireLatch } from '../../entities/CdrIngestAcquireLatch'
import { CdrOrgIngestLease, type CdrOrgIngestLeaseClass } from '../../entities/CdrOrgIngestLease'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { OrgIngestBusyError, launchIngestWork } from './ingestRunRegistry'
import { interruptRunningIngestsForOrg, isRunningIngestHeartbeatStale } from './staleIngestRuns'
import { NOAH_ES_EVENT_HEARTBEAT_STALE_MS } from '../noahEs/noahEsEventConstants'

export const INGEST_ACQUIRE_LATCH_ID = 1
export const ORG_INGEST_LEASE_MS = 6 * 60 * 60 * 1000
/** Matches harvest heartbeat cadence; keep the lease alive on attended paths. */
export const ATTENDED_LEASE_RENEW_MS = 30_000

export type OrgIngestLeaseClass = CdrOrgIngestLeaseClass
export type OrgIngestLeaseSkipReason =
  | 'already-running'
  | 'concurrency-cap'
  | 'heavy-cap'
  | 'background-cap'
  | 'event-cap'
  | 'collapse-cap'

export type AcquireOrgIngestLeaseResult =
  | { ok: true; tookOverStale: boolean }
  | { ok: false; reason: OrgIngestLeaseSkipReason }

export type ScheduledHarvestCaps = {
  maxConcurrent: number
  maxConcurrentHeavy: number
}

/** Heartbeat renew affected 0 rows — another holder took this org. Do not continue writing. */
export class LostOrgIngestLeaseError extends Error {
  readonly orgId: number
  readonly holder: string

  constructor(orgId: number, holder: string) {
    super(`Lost ingest lease for org ${orgId}`)
    this.name = 'LostOrgIngestLeaseError'
    this.orgId = orgId
    this.holder = holder
  }
}

/**
 * Process-lifetime holder. Must not be `api-${pid}` alone: every Fargate API
 * task is typically PID 1 (`desired_count = 3`), so SIGTERM on one task would
 * `releaseAllLeasesForHolder` for the other two.
 */
let apiIngestLeaseHolder: string | undefined

export function getApiIngestLeaseHolder(): string {
  if (apiIngestLeaseHolder == null) {
    apiIngestLeaseHolder = `api-${process.pid}-${randomUUID()}`
  }
  return apiIngestLeaseHolder
}

/** Suno harvest caps. `background` is intentionally absent (ADR-0011). */
const SCHEDULED_LEASE_CLASSES: readonly OrgIngestLeaseClass[] = ['incremental', 'full']

function isUnexpired(row: CdrOrgIngestLease, now: Date): boolean {
  return row.expiresAt.getTime() > now.getTime()
}

function eventRunStillLive(
  liveRun: { updatedAt: Date | null; sourceRef: string } | null,
  now: Date,
): boolean {
  if (liveRun?.updatedAt == null) return false
  if (liveRun.sourceRef === 'noah-es-event-drain') {
    return now.getTime() - liveRun.updatedAt.getTime() < NOAH_ES_EVENT_HEARTBEAT_STALE_MS
  }
  return !isRunningIngestHeartbeatStale(liveRun.updatedAt, now)
}

export async function acquireOrgIngestLease(
  dataSource: DataSource,
  opts: {
    orgId: number
    holder: string
    class: OrgIngestLeaseClass
    countTowardCap: boolean
    caps: ScheduledHarvestCaps
    /** Required when class is `background`. Counted inside this latch. */
    backgroundCap?: number
    /** Required when class is `event`. Not a Suno cap. */
    eventCap?: number
    /** Required when class is `collapse`. Not the attended class. */
    collapseCap?: number
    now?: Date
    leaseMs?: number
  },
): Promise<AcquireOrgIngestLeaseResult> {
  const now = opts.now ?? new Date()
  const leaseMs = opts.leaseMs ?? ORG_INGEST_LEASE_MS
  const expiresAt = new Date(now.getTime() + leaseMs)

  return dataSource.transaction(async (manager) => {
    const latch = await manager.getRepository(CdrIngestAcquireLatch).findOne({
      where: { id: INGEST_ACQUIRE_LATCH_ID },
      lock: { mode: 'pessimistic_write' },
    })
    if (latch == null) {
      throw new Error('cdr_ingest_acquire_latch id=1 is missing; run migrations')
    }

    const leaseRepo = manager.getRepository(CdrOrgIngestLease)
    const existing = await leaseRepo.findOne({ where: { orgId: opts.orgId } })

    if (existing != null && isUnexpired(existing, now)) {
      return { ok: false, reason: 'already-running' }
    }

    const liveRun = await manager.getRepository(CdrIngestionRun).findOne({
      where: { orgId: opts.orgId, status: 'running' },
      select: { id: true, updatedAt: true, sourceRef: true },
      order: { updatedAt: 'DESC' },
    })
    const takingOverExpired = existing != null && !isUnexpired(existing, now)
    // A live run blocks the org. An event-drain run uses the two-minute
    // heartbeat whatever class is acquiring, including when its lease row is gone.
    const runStillLive = eventRunStillLive(liveRun, now)
    if (liveRun != null && runStillLive) {
      return { ok: false, reason: 'already-running' }
    }

    if (opts.class === 'event') {
      const cap = opts.eventCap ?? 2
      const all = await leaseRepo.find()
      const eventCount = all.filter((row) => isUnexpired(row, now) && row.class === 'event').length
      if (eventCount >= cap) return { ok: false, reason: 'event-cap' }
    } else if (opts.class === 'collapse') {
      const cap = opts.collapseCap ?? 1
      const all = await leaseRepo.find()
      const collapseCount = all.filter(
        (row) => isUnexpired(row, now) && row.class === 'collapse',
      ).length
      if (collapseCount >= cap) return { ok: false, reason: 'collapse-cap' }
    } else if (opts.class === 'background') {
      const cap = opts.backgroundCap ?? 1
      const all = await leaseRepo.find()
      const backgroundCount = all.filter(
        (row) => isUnexpired(row, now) && row.class === 'background',
      ).length
      if (backgroundCount >= cap) {
        return { ok: false, reason: 'background-cap' }
      }
    } else if (opts.countTowardCap) {
      const all = await leaseRepo.find()
      const unexpiredScheduled = all.filter(
        (row) => isUnexpired(row, now) && SCHEDULED_LEASE_CLASSES.includes(row.class),
      )
      if (unexpiredScheduled.length >= opts.caps.maxConcurrent) {
        return { ok: false, reason: 'concurrency-cap' }
      }
      const heavyCount = unexpiredScheduled.filter((row) => row.class === 'full').length
      if (opts.class === 'full' && heavyCount >= opts.caps.maxConcurrentHeavy) {
        return { ok: false, reason: 'heavy-cap' }
      }
    }

    if (existing != null) {
      await leaseRepo.update(
        { orgId: opts.orgId },
        {
          holder: opts.holder,
          class: opts.class,
          acquiredAt: now,
          expiresAt,
        },
      )
    } else {
      await leaseRepo.insert({
        orgId: opts.orgId,
        holder: opts.holder,
        class: opts.class,
        acquiredAt: now,
        expiresAt,
      })
    }

    // A stale running row is interrupted even when its lease row is already gone.
    // Otherwise the new acquire and the old run are both `running`.
    const staleRun = liveRun != null && !runStillLive
    if (staleRun || takingOverExpired) {
      await interruptRunningIngestsForOrg(manager, opts.orgId, {
        now,
        reason: staleRun ? 'stale_run_takeover' : 'stale_org_lease_takeover',
      })
    }

    return { ok: true, tookOverStale: staleRun || takingOverExpired }
  })
}

export async function renewOrgIngestLease(
  dataSource: DataSource,
  orgId: number,
  holder: string,
  opts: { now?: Date; leaseMs?: number } = {},
): Promise<void> {
  const now = opts.now ?? new Date()
  const leaseMs = opts.leaseMs ?? ORG_INGEST_LEASE_MS
  const result = await dataSource
    .getRepository(CdrOrgIngestLease)
    .update({ orgId, holder }, { expiresAt: new Date(now.getTime() + leaseMs) })
  if ((result.affected ?? 0) === 0) {
    throw new LostOrgIngestLeaseError(orgId, holder)
  }
}

export async function releaseOrgIngestLease(
  dataSource: DataSource,
  orgId: number,
  holder: string,
): Promise<void> {
  await dataSource.getRepository(CdrOrgIngestLease).delete({ orgId, holder })
}

export async function releaseAllLeasesForHolder(
  dataSource: DataSource,
  holder: string,
): Promise<void> {
  await dataSource.getRepository(CdrOrgIngestLease).delete({ holder })
}

export type AttendedIngestLease = {
  holder: string
  /** Throws `LostOrgIngestLeaseError` after a background renew lost the row. */
  throwIfAborted: () => void
  renew: () => Promise<void>
  release: () => Promise<void>
}

type AttendedLeaseHandle = AttendedIngestLease & {
  abortLostLease: (err: LostOrgIngestLeaseError) => void
}

function createAttendedLeaseHandle(
  dataSource: DataSource,
  orgId: number,
  holder: string,
): AttendedLeaseHandle {
  const abort = new AbortController()
  const throwIfAborted = (): void => {
    if (!abort.signal.aborted) return
    const reason = abort.signal.reason
    if (reason instanceof LostOrgIngestLeaseError) throw reason
    throw new LostOrgIngestLeaseError(orgId, holder)
  }
  return {
    holder,
    throwIfAborted,
    abortLostLease: (err) => {
      if (!abort.signal.aborted) abort.abort(err)
    },
    renew: async () => {
      throwIfAborted()
      await renewOrgIngestLease(dataSource, orgId, holder)
    },
    release: () => releaseOrgIngestLease(dataSource, orgId, holder),
  }
}

export async function beginAttendedOrgIngestLease(
  dataSource: DataSource,
  orgId: number,
): Promise<AttendedIngestLease> {
  const holder = getApiIngestLeaseHolder()
  const acquired = await acquireOrgIngestLease(dataSource, {
    orgId,
    holder,
    class: 'attended',
    countTowardCap: false,
    caps: { maxConcurrent: 1, maxConcurrentHeavy: 1 },
  })
  if (!acquired.ok) {
    throw new OrgIngestBusyError(orgId)
  }
  return createAttendedLeaseHandle(dataSource, orgId, holder)
}

/**
 * Acquire `class=attended` before the `running` row exists, then launch work
 * that renews the lease while running and releases it when it settles.
 * Fire-and-forget callers must not release when this function returns.
 */
export async function launchAttendedIngestWork(opts: {
  dataSource: DataSource
  orgId: number
  createRun: () => Promise<Pick<CdrIngestionRun, 'id' | 'orgId' | 'sourceRef'>>
  awaitCompletion: boolean
  work: (
    run: Pick<CdrIngestionRun, 'id' | 'orgId' | 'sourceRef'>,
    lease: AttendedIngestLease,
  ) => Promise<void>
  onUnhandledError: (err: unknown) => void
}): Promise<Pick<CdrIngestionRun, 'id' | 'orgId' | 'sourceRef'>> {
  const lease = await beginAttendedOrgIngestLease(opts.dataSource, opts.orgId)
  try {
    const run = await opts.createRun()
    await launchIngestWork({
      run,
      awaitCompletion: opts.awaitCompletion,
      work: () => runAttendedWorkWithLeaseRenew(opts.dataSource, opts.orgId, run, lease, opts.work),
      onUnhandledError: opts.onUnhandledError,
    })
    return run
  } catch (err) {
    await lease.release()
    throw err
  }
}

async function runAttendedWorkWithLeaseRenew(
  dataSource: DataSource,
  orgId: number,
  run: Pick<CdrIngestionRun, 'id' | 'orgId' | 'sourceRef'>,
  lease: AttendedIngestLease,
  work: (
    run: Pick<CdrIngestionRun, 'id' | 'orgId' | 'sourceRef'>,
    lease: AttendedIngestLease,
  ) => Promise<void>,
): Promise<void> {
  const handle = lease as AttendedLeaseHandle
  const interval = setInterval(() => {
    void handle.renew().catch((err) => {
      if (err instanceof LostOrgIngestLeaseError) {
        clearInterval(interval)
        handle.abortLostLease(err)
        void interruptRunningIngestsForOrg(dataSource, orgId, { reason: 'lost_lease' })
        return
      }
      console.error('CDR attended ingest lease renew failed', err)
    })
  }, ATTENDED_LEASE_RENEW_MS)
  try {
    await work(run, handle)
  } finally {
    clearInterval(interval)
    await handle.release()
  }
}
