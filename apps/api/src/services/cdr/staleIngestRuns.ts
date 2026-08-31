import type { DataSource, EntityManager } from 'typeorm'
import { LessThan } from 'typeorm'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'

/**
 * Maximum gap since the last harvest heartbeat (`updated_at`) before a `running`
 * row is treated as dead. A live long run must keep touching the row; a dead
 * task stops heartbeating and is still swept.
 */
export const STALE_RUNNING_INGEST_MAX_AGE_MS = 6 * 60 * 60 * 1000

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

export const SCHEDULED_HARVEST_SOURCE_REFS = [
  SCHEDULED_INCREMENTAL_SOURCE_REF,
  SCHEDULED_FULL_SOURCE_REF,
] as const

/**
 * Mark `running` rows whose last heartbeat (`updated_at`) is older than
 * `maxAgeMs` as `interrupted`. Safe across API tasks: a live harvest on another
 * task keeps writing `updated_at`.
 */
export async function interruptStaleRunningIngests(
  dataSource: DataSource,
  opts: { maxAgeMs?: number; now?: Date } = {},
): Promise<number> {
  const maxAgeMs = opts.maxAgeMs ?? STALE_RUNNING_INGEST_MAX_AGE_MS
  const now = opts.now ?? new Date()
  const cutoff = staleRunningUpdatedAtCutoff(now, maxAgeMs)

  const result = await dataSource.getRepository(CdrIngestionRun).update(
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
  return result.affected ?? 0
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
    { orgId, status: 'running' },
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
