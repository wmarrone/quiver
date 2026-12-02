import type { PlatformJobKey, PlatformJobOutcome } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { PlatformJobRun } from '../../entities/PlatformJobRun'

export type JobHeartbeatOutcome<T = unknown> = {
  outcome?: PlatformJobOutcome
  counts?: Record<string, number>
  errorCode?: string | null
  result?: T
}

const FIXED_ERROR_CODE_RE = /^[a-z0-9_.:-]{1,64}$/i

/**
 * Clamp an error code to a safe, fixed identifier (no raw upstream text or PHI).
 */
export function sanitizeJobErrorCode(raw: string | null | undefined): string | null {
  if (raw == null) return null
  const trimmed = raw.trim()
  if (trimmed.length === 0) return null
  if (FIXED_ERROR_CODE_RE.test(trimmed)) return trimmed
  return 'job_error'
}

function errorCodeFromThrown(err: unknown): string {
  if (err != null && typeof err === 'object') {
    const code = (err as { code?: unknown }).code
    if (typeof code === 'string' && FIXED_ERROR_CODE_RE.test(code.trim())) {
      return code.trim().slice(0, 64)
    }
    const name = (err as { name?: unknown }).name
    if (typeof name === 'string' && FIXED_ERROR_CODE_RE.test(name.trim())) {
      return name.trim().slice(0, 64)
    }
  }
  return 'unhandled_error'
}

function sanitizeCounts(raw: Record<string, number> | undefined): Record<string, number> | null {
  if (raw == null) return null
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = v
    }
  }
  return Object.keys(out).length > 0 ? out : null
}

/**
 * Wraps a scheduled job execution with a `platform_job_run` heartbeat row (R4).
 * Heartbeat DB failures are logged via structured logging and NEVER abort or mask
 * the underlying job (AC6).
 */
export async function runWithJobHeartbeat<T = void>(
  dataSource: DataSource,
  jobKey: PlatformJobKey,
  fn: () => Promise<JobHeartbeatOutcome<T> | void>,
  opts?: { now?: () => Date },
): Promise<T | undefined> {
  const nowFn = opts?.now ?? (() => new Date())
  let runId: string | null = null
  try {
    const repo = dataSource.getRepository(PlatformJobRun)
    const row = repo.create({
      jobKey,
      startedAt: nowFn(),
      finishedAt: null,
      outcome: null,
      counts: null,
      errorCode: null,
    })
    const saved = await repo.save(row)
    runId = saved.id
  } catch (err) {
    const errorName = err instanceof Error ? err.name : 'Error'
    console.warn(
      JSON.stringify({
        event: 'job_heartbeat_start_failed',
        jobKey,
        errorName,
      }),
    )
  }

  try {
    const out = await fn()
    const outcome: PlatformJobOutcome = out?.outcome ?? 'ok'
    const counts = sanitizeCounts(out?.counts)
    const errorCode = sanitizeJobErrorCode(out?.errorCode)

    if (runId != null) {
      try {
        await dataSource.getRepository(PlatformJobRun).update(runId, {
          finishedAt: nowFn(),
          outcome,
          counts,
          errorCode,
        })
      } catch (err) {
        const errorName = err instanceof Error ? err.name : 'Error'
        console.warn(
          JSON.stringify({
            event: 'job_heartbeat_finish_failed',
            jobKey,
            outcome,
            errorName,
          }),
        )
      }
    }
    return out?.result
  } catch (err) {
    if (runId != null) {
      try {
        await dataSource.getRepository(PlatformJobRun).update(runId, {
          finishedAt: nowFn(),
          outcome: 'failed',
          errorCode: errorCodeFromThrown(err),
        })
      } catch (updateErr) {
        const errorName = updateErr instanceof Error ? updateErr.name : 'Error'
        console.warn(
          JSON.stringify({
            event: 'job_heartbeat_finish_failed',
            jobKey,
            outcome: 'failed',
            errorName,
          }),
        )
      }
    }
    throw err
  }
}

/**
 * Prunes `platform_job_run` rows older than `retentionDays` (default 90).
 * Runs in `document-reaper` outside the `documents_reaper_enabled` toggle.
 * Never throws so pruning failures never abort the reaper job.
 */
export async function pruneOldJobRuns(
  dataSource: DataSource,
  retentionDays = 90,
  now: Date = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000)
  try {
    const res = await dataSource
      .getRepository(PlatformJobRun)
      .createQueryBuilder()
      .delete()
      .from(PlatformJobRun)
      .where('started_at < :cutoff', { cutoff })
      .execute()
    return res.affected ?? 0
  } catch (err) {
    const errorName = err instanceof Error ? err.name : 'Error'
    console.warn(
      JSON.stringify({
        event: 'job_heartbeat_prune_failed',
        retentionDays,
        errorName,
      }),
    )
    return 0
  }
}
