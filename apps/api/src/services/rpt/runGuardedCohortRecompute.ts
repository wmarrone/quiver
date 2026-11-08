import { generateSlug } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { getCommitSha } from '../../config/env'
import { LostOrgIngestLeaseError } from '../cdr/orgIngestLease'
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
import { writeMonthlyKpiHistory } from '../kpiHistory/writeMonthlyKpiHistory'
import { writeOrgPlannerMetricSnapshot } from '../vcp/vcpPlannerMetricSnapshot'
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
  receiptSlug?: string
  taskId?: string | null
  /**
   * The work queue finishes the row before releasing the lock. Leaving the
   * release in this function opens a gap where the row is still `running`
   * and the lock is already gone, so a concurrent reclaim marks it interrupted.
   */
  deferRelease?: boolean
  throwIfLostLease?: () => void
}

export type CohortRunOutcome =
  | 'completed'
  | 'skipped_lock_held'
  | 'malformed_payload'
  | 'lock_expired_before_start'
  | 'version_changed'
  | 'cohort_lock_lost'
  | 'handler_failed'
  | 'completion_audit_failed'

export type CohortFailureOutcome = Exclude<CohortRunOutcome, 'completed' | 'skipped_lock_held'>

const COHORT_RUN_OUTCOMES: Record<CohortRunOutcome, true> = {
  completed: true,
  skipped_lock_held: true,
  malformed_payload: true,
  lock_expired_before_start: true,
  version_changed: true,
  cohort_lock_lost: true,
  handler_failed: true,
  completion_audit_failed: true,
}

export function isCohortRunOutcome(outcome: string): outcome is CohortRunOutcome {
  return Object.prototype.hasOwnProperty.call(COHORT_RUN_OUTCOMES, outcome)
}

export function isCohortRunFailure(outcome: CohortRunOutcome): outcome is CohortFailureOutcome {
  switch (outcome) {
    case 'completed':
    case 'skipped_lock_held':
      return false
    case 'malformed_payload':
    case 'lock_expired_before_start':
    case 'version_changed':
    case 'cohort_lock_lost':
    case 'handler_failed':
    case 'completion_audit_failed':
      return true
    default: {
      const unreachable: never = outcome
      return unreachable
    }
  }
}

export type GuardedCohortRunResult = {
  outcome: CohortRunOutcome
  skipped: boolean
  counts: CohortMonthWriteCounts
  snapshotRows: number
}

function completionFrom(
  base: CohortRunDetails,
  counts: CohortMonthWriteCounts,
  outcome: 'succeeded' | 'failed',
  extra?: { reason?: string; workerCommitSha?: string | null; snapshotRows?: number },
): CohortCompletionDetails {
  return {
    ...base,
    ...counts,
    outcome,
    ...(extra?.reason != null ? { reason: extra.reason } : {}),
    ...(extra?.workerCommitSha !== undefined ? { workerCommitSha: extra.workerCommitSha } : {}),
    ...(extra?.snapshotRows != null ? { snapshotRows: extra.snapshotRows } : {}),
  }
}

async function failWith(
  input: GuardedCohortRunInput,
  base: CohortRunDetails,
  counts: CohortMonthWriteCounts,
  reason: Exclude<CohortFailureOutcome, 'completion_audit_failed' | 'malformed_payload'>,
  extra?: { workerCommitSha?: string | null },
): Promise<GuardedCohortRunResult> {
  const wrote = await writeCompletionRetry(
    input,
    completionFrom(base, counts, 'failed', { reason, ...extra }),
  )
  return {
    outcome: wrote ? reason : 'completion_audit_failed',
    skipped: false,
    counts,
    snapshotRows: 0,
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
  } catch {
    try {
      await attempt()
      return true
    } catch (second) {
      const name = second instanceof Error ? second.name : 'Error'
      console.error(
        `[cohort-recompute] org=${input.orgId} run=${input.runSlug} completion-audit-failed name=${name}`,
      )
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
    return { outcome: 'malformed_payload', skipped: false, counts: ZERO, snapshotRows: 0 }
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
      return { outcome: 'skipped_lock_held', skipped: true, counts: ZERO, snapshotRows: 0 }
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
    start: input.identity.systemActor?.startsWith('vcp-nightly:') ? 'scheduled' : 'manual',
    ...(input.receiptSlug != null ? { receiptSlug: input.receiptSlug } : {}),
    ...(input.taskId != null ? { taskId: input.taskId } : {}),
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
      return failWith(input, base, ZERO, 'lock_expired_before_start')
    }
    lastSuccessMs = instantMs()

    const workerVersion = patientCohortComputationVersion()
    if (workerVersion !== input.newVersion) {
      return failWith(input, base, ZERO, 'version_changed', { workerCommitSha: getCommitSha() })
    }

    const cohorts = createRptPatientCohortsService(input.dataSource)
    let counts = ZERO
    const throwIfStopped = (): void => {
      input.throwIfLostLease?.()
      if (lost) throw new CohortFenceLostError()
    }
    try {
      counts = await cohorts.recomputeOrgMonths(input.orgId, from, to, {
        throwIfLostLease: throwIfStopped,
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
        return failWith(input, base, counts, 'cohort_lock_lost')
      }
      return failWith(input, base, counts, 'handler_failed')
    }

    let snapshotRows = 0
    try {
      snapshotRows = await writeOrgPlannerMetricSnapshot(
        input.dataSource,
        input.orgId,
        new Date(),
        throwIfStopped,
        { holder },
      )
      const historyFrom = parseCalendarMonth(input.from)
      const historyTo = parseCalendarMonth(input.to)
      if (historyFrom != null && historyTo != null) {
        snapshotRows += await writeMonthlyKpiHistory(
          input.dataSource,
          input.orgId,
          historyFrom,
          historyTo,
          holder,
          throwIfStopped,
        )
      }
    } catch (err) {
      if (err instanceof LostOrgIngestLeaseError) {
        await writeCompletionRetry(
          input,
          completionFrom(base, counts, 'failed', { reason: 'lost_lease' }),
        )
        throw err
      }
      if (err instanceof CohortFenceLostError) {
        return failWith(input, base, counts, 'cohort_lock_lost')
      }
      return failWith(input, base, counts, 'handler_failed')
    }

    const wrote = await writeCompletionRetry(
      input,
      completionFrom(base, counts, 'succeeded', { snapshotRows }),
    )
    if (!wrote) {
      return { outcome: 'completion_audit_failed', skipped: false, counts, snapshotRows }
    }
    return { outcome: 'completed', skipped: false, counts, snapshotRows }
  } finally {
    stopTimer()
    if (input.deferRelease !== true) {
      await releaseCohortRecomputeLock(input.dataSource, input.orgId, holder)
    }
  }
}
