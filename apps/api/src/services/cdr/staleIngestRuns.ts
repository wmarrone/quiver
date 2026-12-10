import type { DataSource, EntityManager, FindOptionsWhere } from 'typeorm'
import { In, LessThan, Not } from 'typeorm'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'

/**
 * Maximum gap since the last harvest heartbeat (`updated_at`) before a `running`
 * row is treated as dead. A live long run must keep touching the row; a dead
 * task stops heartbeating and is still swept.
 */
export const STALE_RUNNING_INGEST_MAX_AGE_MS = 6 * 60 * 60 * 1000
/** Short liveness window for 5-minute visit-window pulls (3× the 30s heartbeat). */
export const VISIT_WINDOW_HEARTBEAT_STALE_MS = 90_000

export function staleRunningUpdatedAtCutoff(
  now: Date,
  maxAgeMs = STALE_RUNNING_INGEST_MAX_AGE_MS,
): Date {
  return new Date(now.getTime() - maxAgeMs)
}

/** True when the last heartbeat is older than the liveness window. Ignores `started_at`. */
export function isRunningIngestHeartbeatStale(
  updatedAt: Date,
  now: Date,
  maxAgeMs = STALE_RUNNING_INGEST_MAX_AGE_MS,
): boolean {
  return updatedAt.getTime() < staleRunningUpdatedAtCutoff(now, maxAgeMs).getTime()
}

export const SCHEDULED_INCREMENTAL_SOURCE_REF = 'suno-scheduled-incremental'
export const SCHEDULED_FULL_SOURCE_REF = 'suno-scheduled-full'
export const VISIT_WINDOW_TIER2_SOURCE_REF = 'suno-visit-window-tier2'
export const VISIT_WINDOW_CATCH_UP_SOURCE_REF = 'suno-visit-window-catch-up'
/** Dedicated Lane B visit-day intake source ref (QVR-221, Bob item 2). */
export const VISIT_DAY_INTAKE_SOURCE_REF = 'suno-visit-day-intake'

export const VISIT_WINDOW_SOURCE_REFS = [
  VISIT_WINDOW_TIER2_SOURCE_REF,
  VISIT_WINDOW_CATCH_UP_SOURCE_REF,
] as const

export const SHORT_HEARTBEAT_SOURCE_REFS = [
  ...VISIT_WINDOW_SOURCE_REFS,
  VISIT_DAY_INTAKE_SOURCE_REF,
] as const

export const SCHEDULED_HARVEST_SOURCE_REFS = [
  SCHEDULED_INCREMENTAL_SOURCE_REF,
  SCHEDULED_FULL_SOURCE_REF,
  VISIT_WINDOW_TIER2_SOURCE_REF,
  VISIT_WINDOW_CATCH_UP_SOURCE_REF,
] as const

export function isVisitWindowSourceRef(sourceRef: string): boolean {
  return (VISIT_WINDOW_SOURCE_REFS as readonly string[]).includes(sourceRef)
}

/**
 * Mark `running` rows whose last heartbeat (`updated_at`) is older than
 * `maxAgeMs` as `interrupted` (and visit-window `running` rows past 90 s).
 * Safe across API tasks: a live harvest on another task keeps writing `updated_at`.
 */
export async function interruptStaleRunningIngests(
  dataSource: DataSource,
  opts: { maxAgeMs?: number; now?: Date } = {},
): Promise<number> {
  const maxAgeMs = opts.maxAgeMs ?? STALE_RUNNING_INGEST_MAX_AGE_MS
  const now = opts.now ?? new Date()
  const repo = dataSource.getRepository(CdrIngestionRun)

  const vwMaxAgeMs = Math.min(maxAgeMs, VISIT_WINDOW_HEARTBEAT_STALE_MS)
  const vwCutoff = staleRunningUpdatedAtCutoff(now, vwMaxAgeMs)
  const vwResult = await repo.update(
    {
      status: 'running',
      sourceRef: In([...SHORT_HEARTBEAT_SOURCE_REFS]),
      updatedAt: LessThan(vwCutoff),
    },
    {
      status: 'interrupted',
      finishedAt: now,
      errorsSummary: {
        interrupted_reason: 'stale_running',
        stale_after_ms: vwMaxAgeMs,
      },
    },
  )

  const cutoff = staleRunningUpdatedAtCutoff(now, maxAgeMs)
  const result = await repo.update(
    {
      status: 'running',
      updatedAt: LessThan(cutoff),
    },
    {
      status: 'interrupted',
      finishedAt: now,
      errorsSummary: {
        interrupted_reason: 'stale_running',
        stale_after_ms: maxAgeMs,
      },
    },
  )
  return (vwResult.affected ?? 0) + (result.affected ?? 0)
}

/**
 * Single shared live-org-ingest blocking predicate (QVR-221, Bob item 2 & Bob SF4).
 * Excludes Lane B (`suno-visit-day-intake`) so visit-day intake runs never
 * block scheduled harvests, attended Sync Now, connection UI status, or regular lease takeover.
 */
export function orgIngestBlockingWhere(orgId: number): FindOptionsWhere<CdrIngestionRun> {
  return {
    orgId,
    status: 'running',
    sourceRef: Not(VISIT_DAY_INTAKE_SOURCE_REF),
  }
}

/**
 * Interrupt leftover `running` rows for one org after taking over that org's
 * expired lease. Do not use a cluster-wide scheduled-source update — overlapping
 * ticks mean another org's harvest may still be live.
 */
export async function interruptRunningIngestsForOrg(
  source: DataSource | EntityManager,
  orgId: number,
  opts: { now?: Date; reason?: string } = {},
): Promise<number> {
  const now = opts.now ?? new Date()
  const result = await source.getRepository(CdrIngestionRun).update(
    orgIngestBlockingWhere(orgId),
    {
      status: 'interrupted',
      finishedAt: now,
      errorsSummary: {
        interrupted_reason: opts.reason ?? 'stale_org_lease_takeover',
      },
    },
  )
  return result.affected ?? 0
}

/**
 * Interrupt leftover visit-day intake `running` rows for one org after taking
 * over an expired `cdr_intake_visit_day_lease` (Bob item 2). Never touches
 * regular org-ingest or Lane A runs.
 */
export async function interruptRunningVisitDayIntakeForOrg(
  source: DataSource | EntityManager,
  orgId: number,
  opts: { now?: Date; reason?: string } = {},
): Promise<number> {
  const now = opts.now ?? new Date()
  const result = await source.getRepository(CdrIngestionRun).update(
    { orgId, status: 'running', sourceRef: VISIT_DAY_INTAKE_SOURCE_REF },
    {
      status: 'interrupted',
      finishedAt: now,
      errorsSummary: {
        interrupted_reason: opts.reason ?? 'stale_intake_visit_day_lease_takeover',
      },
    },
  )
  return result.affected ?? 0
}
