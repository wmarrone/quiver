import { generateSlug } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { getCommitSha } from '../../config/env'
import {
  acquireCohortRecomputeLock,
  CohortFenceLostError,
  releaseCohortRecomputeLock,
  renewCohortRecomputeLock,
} from './cohortRecomputeLock'
import {
  COHORT_RECOMPUTE_LOCK_RENEW_MS,
  COHORT_RECOMPUTE_RENEW_LOST_AFTER_MS,
  COHORT_RECOMPUTE_RUNNING_TTL_MS,
  instantMs,
  scheduleCohortRenew,
} from './cohortRecomputeClock'
import {
  writeCohortCompletionIfAbsent,
  writeCohortIntentJob,
  writeCohortSkip,
  type CohortAuditIdentity,
  type CohortCompletionDetails,
  type CohortRunDetails,
} from './cohortRecomputeAudit'
import { patientCohortComputationVersion } from './patientCohortComputationVersion'
import {
  CohortMonthsStoppedError,
  createRptPatientCohortsService,
  type CohortMonthWriteCounts,
} from './rptPatientCohortsService'
import { parseCalendarMonth } from './rptProviderHoursService'

const ZERO: CohortMonthWriteCounts = { monthsVisited: 0, rowsDeleted: 0, rowsInserted: 0 }

export type GuardedCohortRunInput = {
  dataSource: DataSource
  orgId: number
  from: string
  to: string
  /** Set when the HTTP worker already holds the lock. Nightly omits it and acquires. */
  holder?: string
  runSlug: string
  identity: CohortAuditIdentity
  oldVersion: number
  newVersion: number
  environment: string
  commitSha: string | null
  /** Nightly and vcp.precompute write the intent here. The HTTP worker already did. */
  writeIntent: boolean
  /**
   * The work queue finishes the row before releasing the lock. Leaving the
   * release in this function opens a gap where the row is still `running`
   * and the lock is already gone, so a concurrent reclaim marks it interrupted.
   */
  deferRelease?: boolean
  throwIfLostLease?: () => void
}

export type GuardedCohortRunResult = {
  outcome: string
  skipped: boolean
  counts: CohortMonthWriteCounts
}

function completionFrom(
  base: CohortRunDetails,
  counts: CohortMonthWriteCounts,
  outcome: 'succeeded' | 'failed',
  extra?: { reason?: string; workerCommitSha?: string | null },
): CohortCompletionDetails {
  return {
    ...base,
    ...counts,
    outcome,
    ...(extra?.reason != null ? { reason: extra.reason } : {}),
    ...(extra?.workerCommitSha !== undefined ? { workerCommitSha: extra.workerCommitSha } : {}),
  }
}

async function writeCompletionRetry(
  input: GuardedCohortRunInput,
  details: CohortCompletionDetails,
): Promise<boolean> {
  const attempt = async () => {
    await writeCohortCompletionIfAbsent(input.dataSource, input.orgId, input.identity, details)
  }
  try {
    await attempt()
    return true
  } catch (first) {
    try {
      await attempt()
      return true
    } catch (second) {
      const name = second instanceof Error ? second.name : 'Error'
      console.error(
        `[cohort-recompute] org=${input.orgId} run=${input.runSlug} completion-audit-failed name=${name}`,
      )
      void first
      return false
    }
  }
}

/**
 * The only caller of recomputeOrgMonths. Acquires when no holder is passed.
 * Always passes the in-transaction fence. Releases only this holder's row.
 */
export async function runGuardedCohortRecompute(
  input: GuardedCohortRunInput,
): Promise<GuardedCohortRunResult> {
  const from = parseCalendarMonth(input.from)
  const to = parseCalendarMonth(input.to)
  if (from == null || to == null) {
    return { outcome: 'malformed_payload', skipped: false, counts: ZERO }
  }

  let holder = input.holder
  if (holder == null) {
    holder = generateSlug()
    const acquired = await acquireCohortRecomputeLock(
      input.dataSource,
      input.orgId,
      holder,
      COHORT_RECOMPUTE_RUNNING_TTL_MS,
    )
    if (!acquired) {
      await writeCohortSkip(input.dataSource, input.orgId, input.identity, {
        from: input.from,
        to: input.to,
        environment: input.environment,
      })
      return { outcome: 'skipped_lock_held', skipped: true, counts: ZERO }
    }
  }

  const base: CohortRunDetails = {
    runSlug: input.runSlug,
    from: input.from,
    to: input.to,
    orgId: input.orgId,
    oldVersion: input.oldVersion,
    newVersion: input.newVersion,
    environment: input.environment,
    commitSha: input.commitSha,
    ...(input.identity.systemActor != null ? { systemActor: input.identity.systemActor } : {}),
  }

  let lost = false
  let lastSuccessMs = instantMs()
  const markLostFromRenew = (ok: boolean): void => {
    if (!ok) lost = true
    else lastSuccessMs = instantMs()
  }

  const renew = async (): Promise<void> => {
    try {
      const ok = await renewCohortRecomputeLock(input.dataSource, input.orgId, holder!)
      markLostFromRenew(ok)
    } catch {
      if (instantMs() - lastSuccessMs > COHORT_RECOMPUTE_RENEW_LOST_AFTER_MS) {
        lost = true
      }
    }
  }

  const stopTimer = scheduleCohortRenew(() => {
    void renew()
  }, COHORT_RECOMPUTE_LOCK_RENEW_MS)

  try {
    if (input.writeIntent) {
      await writeCohortIntentJob(input.dataSource, input.orgId, input.identity, base)
    }

    const switched = await renewCohortRecomputeLock(input.dataSource, input.orgId, holder)
    if (!switched) {
      const wrote = await writeCompletionRetry(
        input,
        completionFrom(base, ZERO, 'failed', { reason: 'lock_expired_before_start' }),
      )
      return {
        outcome: wrote ? 'lock_expired_before_start' : 'completion_audit_failed',
        skipped: false,
        counts: ZERO,
      }
    }
    lastSuccessMs = instantMs()

    const workerVersion = patientCohortComputationVersion()
    if (workerVersion !== input.newVersion) {
      const wrote = await writeCompletionRetry(
        input,
        completionFrom(base, ZERO, 'failed', {
          reason: 'version_changed',
          workerCommitSha: getCommitSha(),
        }),
      )
      return {
        outcome: wrote ? 'version_changed' : 'completion_audit_failed',
        skipped: false,
        counts: ZERO,
      }
    }

    const cohorts = createRptPatientCohortsService(input.dataSource)
    let counts = ZERO
    try {
      counts = await cohorts.recomputeOrgMonths(input.orgId, from, to, {
        throwIfLostLease: () => {
          input.throwIfLostLease?.()
          if (lost) throw new CohortFenceLostError()
        },
        fence: { holder },
      })
    } catch (err) {
      if (err instanceof CohortMonthsStoppedError) {
        counts = err.counts
        if (err.lease != null) {
          await writeCompletionRetry(
            input,
            completionFrom(base, counts, 'failed', { reason: 'lost_lease' }),
          )
          throw err.lease
        }
        const wrote = await writeCompletionRetry(
          input,
          completionFrom(base, counts, 'failed', { reason: 'cohort_lock_lost' }),
        )
        return {
          outcome: wrote ? 'cohort_lock_lost' : 'completion_audit_failed',
          skipped: false,
          counts,
        }
      }
      const wrote = await writeCompletionRetry(
        input,
        completionFrom(base, counts, 'failed', { reason: 'handler_failed' }),
      )
      return {
        outcome: wrote ? 'handler_failed' : 'completion_audit_failed',
        skipped: false,
        counts,
      }
    }

    const wrote = await writeCompletionRetry(input, completionFrom(base, counts, 'succeeded'))
    if (!wrote) {
      return { outcome: 'completion_audit_failed', skipped: false, counts }
    }
    return { outcome: 'completed', skipped: false, counts }
  } finally {
    stopTimer()
    if (input.deferRelease !== true) {
      await releaseCohortRecomputeLock(input.dataSource, input.orgId, holder)
    }
  }
}
