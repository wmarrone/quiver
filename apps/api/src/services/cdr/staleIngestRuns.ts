import type { DataSource } from 'typeorm'
import { LessThan } from 'typeorm'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'

/** Healthy harvests should finish well under this; shorter windows race live multi-task runs. */
export const STALE_RUNNING_INGEST_MAX_AGE_MS = 6 * 60 * 60 * 1000

export const SCHEDULED_INCREMENTAL_SOURCE_REF = 'suno-scheduled-incremental'

/**
 * Mark `running` rows older than `maxAgeMs` as `interrupted`.
 * Safe across API tasks: a live harvest on another task will still be under 6h.
 */
export async function interruptStaleRunningIngests(
  dataSource: DataSource,
  opts: { maxAgeMs?: number; now?: Date } = {},
): Promise<number> {
  const maxAgeMs = opts.maxAgeMs ?? STALE_RUNNING_INGEST_MAX_AGE_MS
  const now = opts.now ?? new Date()
  const cutoff = new Date(now.getTime() - maxAgeMs)

  const result = await dataSource.getRepository(CdrIngestionRun).update(
    {
      status: 'running',
      startedAt: LessThan(cutoff),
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
 * After taking over a stale scheduled-harvest lock, interrupt leftover scheduled
 * `running` rows. Does not touch operator Bring current / Full resync rows.
 */
export async function interruptRunningScheduledIncrementalIngests(
  dataSource: DataSource,
  opts: { now?: Date } = {},
): Promise<number> {
  const now = opts.now ?? new Date()
  const result = await dataSource.getRepository(CdrIngestionRun).update(
    {
      status: 'running',
      sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
    },
    {
      status: 'interrupted',
      finishedAt: now,
      errorsSummary: {
        interrupted_reason: 'stale_scheduled_lock_takeover',
      },
    },
  )
  return result.affected ?? 0
}
