import { randomUUID } from 'node:crypto'
import type { DataSource, Repository } from 'typeorm'
import { CdrIngestAcquireLatch } from '../../entities/CdrIngestAcquireLatch'
import { CdrOrgIngestLease, type CdrOrgIngestLeaseClass } from '../../entities/CdrOrgIngestLease'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { OrgIngestBusyError, launchIngestWork, orgIngestBlockingWhere } from './ingestRunRegistry'
import {
  interruptRunningIngestsForOrg,
  isRunningIngestHeartbeatStale,
  isVisitWindowSourceRef,
  VISIT_WINDOW_HEARTBEAT_STALE_MS,
} from './staleIngestRuns'
import { NOAH_ES_EVENT_HEARTBEAT_STALE_MS } from '../noahEs/noahEsEventConstants'

export const INGEST_ACQUIRE_LATCH_ID = 1
export const ORG_INGEST_LEASE_MS = 6 * 60 * 60 * 1000
/** Short per-org lease for 5-minute visit-window pulls (3× 30s heartbeat; fast crash takeover). */
export const VISIT_WINDOW_ORG_LEASE_MS = 90_000
export const VISIT_WINDOW_LEASE_HOLDER_PREFIX = 'cdr-visit-window-'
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
  | 'scheduled-priority'

export type AcquireOrgIngestLeaseResult =
  | { ok: true; tookOverStale: boolean }
  | { ok: false; reason: OrgIngestLeaseSkipReason; blockedByVisitWindow?: boolean }

export function createVisitWindowLeaseHolder(): string {
  return `${VISIT_WINDOW_LEASE_HOLDER_PREFIX}${randomUUID()}`
}

export function isVisitWindowLeaseHolder(holder: string | null | undefined): boolean {
  return typeof holder === 'string' && holder.startsWith(VISIT_WINDOW_LEASE_HOLDER_PREFIX)
}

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

function isIngestRunStillLive(
  liveRun: { updatedAt: Date | null; sourceRef: string } | null,
  now: Date,
): boolean {
  if (liveRun?.updatedAt == null) return false
  if (liveRun.sourceRef === 'noah-es-event-drain') {
    return now.getTime() - liveRun.updatedAt.getTime() < NOAH_ES_EVENT_HEARTBEAT_STALE_MS
  }
  if (isVisitWindowSourceRef(liveRun.sourceRef)) {
    return !isRunningIngestHeartbeatStale(liveRun.updatedAt, now, VISIT_WINDOW_HEARTBEAT_STALE_MS)
  }
  return !isRunningIngestHeartbeatStale(liveRun.updatedAt, now)
}

type AcquireOrgIngestLeaseOptions = {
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
  /** Visit-window acquires yield while the 30-min scheduled priority gate is live. */
  yieldToScheduled?: boolean
  now?: Date
  leaseMs?: number
}

async function checkLeaseCap(
  leaseRepo: Repository<CdrOrgIngestLease>,
  opts: AcquireOrgIngestLeaseOptions,
  now: Date,
): Promise<{ ok: false; reason: OrgIngestLeaseSkipReason; blockedByVisitWindow?: boolean } | null> {
  if (opts.class === 'event') {
    const all = await leaseRepo.find()
    const count = all.filter((row) => isUnexpired(row, now) && row.class === 'event').length
    return count >= (opts.eventCap ?? 2) ? { ok: false, reason: 'event-cap' } : null
  }
  if (opts.class === 'collapse') {
    const all = await leaseRepo.find()
    const count = all.filter((row) => isUnexpired(row, now) && row.class === 'collapse').length
    return count >= (opts.collapseCap ?? 1) ? { ok: false, reason: 'collapse-cap' } : null
  }
  if (opts.class === 'background') {
    const all = await leaseRepo.find()
    const count = all.filter((row) => isUnexpired(row, now) && row.class === 'background').length
    return count >= (opts.backgroundCap ?? 1) ? { ok: false, reason: 'background-cap' } : null
  }
  if (!opts.countTowardCap) return null
  const all = await leaseRepo.find()
  const unexpiredScheduled = all.filter(
    (row) => isUnexpired(row, now) && SCHEDULED_LEASE_CLASSES.includes(row.class),
  )
  if (unexpiredScheduled.length >= opts.caps.maxConcurrent) {
    const blockedByVisitWindow = unexpiredScheduled.some((row) =>
      isVisitWindowLeaseHolder(row.holder),
    )
    return {
      ok: false,
      reason: 'concurrency-cap',
      ...(blockedByVisitWindow ? { blockedByVisitWindow: true } : {}),
    }
  }
  const heavyCount = unexpiredScheduled.filter((row) => row.class === 'full').length
  if (opts.class === 'full' && heavyCount >= opts.caps.maxConcurrentHeavy) {
    return { ok: false, reason: 'heavy-cap' }
  }
  return null
}

export async function acquireOrgIngestLease(
  dataSource: DataSource,
  opts: AcquireOrgIngestLeaseOptions,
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
    if (
      opts.yieldToScheduled === true &&
      latch.scheduledPriorityExpiresAt != null &&
      latch.scheduledPriorityExpiresAt.getTime() > now.getTime()
    ) {
      return { ok: false, reason: 'scheduled-priority' }
    }

    const leaseRepo = manager.getRepository(CdrOrgIngestLease)
    const existing = await leaseRepo.findOne({ where: { orgId: opts.orgId } })

    if (existing != null && isUnexpired(existing, now)) {
      const blockedByVisitWindow = isVisitWindowLeaseHolder(existing.holder)
      return {
        ok: false,
        reason: 'already-running',
        ...(blockedByVisitWindow ? { blockedByVisitWindow: true } : {}),
      }
    }

    const liveRun = await manager.getRepository(CdrIngestionRun).findOne({
      where: orgIngestBlockingWhere(opts.orgId),
      select: { id: true, updatedAt: true, sourceRef: true },
      order: { updatedAt: 'DESC' },
    })
    const takingOverExpired = existing != null && !isUnexpired(existing, now)
    const runStillLive = isIngestRunStillLive(liveRun, now)
    if (liveRun != null && runStillLive) {
      const blockedByVisitWindow = isVisitWindowSourceRef(liveRun.sourceRef)
      return {
        ok: false,
        reason: 'already-running',
        ...(blockedByVisitWindow ? { blockedByVisitWindow: true } : {}),
      }
    }

    const capDenied = await checkLeaseCap(leaseRepo, opts, now)
    if (capDenied != null) return capDenied

    if (existing != null) {
      await leaseRepo.update(
        { orgId: opts.orgId },
        { holder: opts.holder, class: opts.class, acquiredAt: now, expiresAt },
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
