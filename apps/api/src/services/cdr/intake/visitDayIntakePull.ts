import { In, IsNull, Not, type DataSource } from 'typeorm'
import { SunoAuthError, SunoClient } from '../../../cdr/adapters/suno/SunoClient'
import { getSunoApiBaseUrl } from '../../../config/env'
import { CdrIntakeFormAssignment } from '../../../entities/CdrIntakeFormAssignment'
import type { EncryptedFieldService } from '../../crypto/EncryptedFieldService'
import { HarvestBudgetAbortedError, isHarvestAbortError } from '../harvestAbortOutcome'
import { unregisterInFlightIngest } from '../ingestRunRegistry'
import { getOrgEhrBearerTokenPlaintext } from '../OrgEhrSecretStore'
import { VISIT_DAY_INTAKE_SOURCE_REF } from '../staleIngestRuns'
import type { OpenVisitWindowCandidate } from '../visitWindow/candidateSelection'
import { VISIT_WINDOW_LOG_PREFIX } from '../visitWindow/constants'
import {
  emitVisitWindowOrgTerminalAudit,
  finishVisitWindowOrgRun,
  linkAbortSignal,
  startVisitWindowOrgRun,
  touchVisitWindowOrgRunHeartbeat,
} from '../visitWindow/orgRunLifecycle'
import { recordVisitWindowAuthFailure } from '../visitWindow/schedulingRules'
import { syncOrgIntakeSubmissions, type IntakeSyncClient } from './CdrIntakeImportService'
import { RETRY_UNLINKED_BATCH_LIMIT_VISIT_DAY } from './intakePatientLinker'
import {
  INTAKE_VISIT_DAY_LEASE_MS,
  INTAKE_VISIT_DAY_RENEW_MS,
  LostIntakeVisitDayLeaseError,
  acquireIntakeVisitDayLease,
  releaseIntakeVisitDayLease,
  renewIntakeVisitDayLease,
} from './intakeVisitDayLease'

export const INTAKE_VISIT_DAY_MAX_CONCURRENT = 2
export const VISIT_DAY_INTAKE_BUDGET_MS = 60_000
export const VISIT_DAY_INTAKE_LAUNCH_RESERVE_MS = 10_000

export type VisitDayIntakeOrgResult = {
  readonly orgId: number
  readonly orgSlug: string
  readonly status: 'succeeded' | 'failed' | 'skipped' | 'interrupted'
  readonly runSlug?: string
  readonly skipReason?: 'already-running' | 'time-budget' | 'lost_lease'
  readonly seen?: number
  readonly created?: number
  readonly error?: string
}

export type RunVisitDayIntakeInput = {
  readonly dataSource: DataSource
  readonly encryptedFields: EncryptedFieldService
  readonly openCandidates: readonly OpenVisitWindowCandidate[]
  readonly holder: string
  readonly nowFn: () => Date
  readonly tickSignal: AbortSignal
  readonly budgetMs?: number
  readonly launchReserveMs?: number
  readonly maxConcurrent?: number
  readonly leaseMs?: number
  readonly renewMs?: number
  readonly createClient?: (token: string, signal: AbortSignal) => IntakeSyncClient
}

async function runSingleOrgVisitDayIntake(input: {
  readonly dataSource: DataSource
  readonly encryptedFields: EncryptedFieldService
  readonly candidate: OpenVisitWindowCandidate
  readonly holder: string
  readonly nowFn: () => Date
  readonly laneSignal: AbortSignal
  readonly leaseMs: number
  readonly renewMs: number
  readonly createClient: (token: string, signal: AbortSignal) => IntakeSyncClient
}): Promise<VisitDayIntakeOrgResult> {
  const { candidate, dataSource, encryptedFields, holder, nowFn, laneSignal, leaseMs, renewMs } =
    input
  const org = candidate.org

  const acquired = await acquireIntakeVisitDayLease(dataSource, {
    orgId: org.id,
    holder,
    now: nowFn(),
    leaseMs,
  })
  if (!acquired) {
    const skipped: VisitDayIntakeOrgResult = {
      orgId: org.id,
      orgSlug: org.slug,
      status: 'skipped',
      skipReason: 'already-running',
    }
    await emitVisitWindowOrgTerminalAudit(dataSource, {
      ...skipped,
      sourceRef: VISIT_DAY_INTAKE_SOURCE_REF,
    })
    return skipped
  }

  const run = await startVisitWindowOrgRun(dataSource, {
    orgId: org.id,
    ehrSystem: org.ehrSystem,
    sourceRef: VISIT_DAY_INTAKE_SOURCE_REF,
    startedAt: nowFn(),
  })

  const orgAbort = new AbortController()
  const unlinkLaneAbort = linkAbortSignal(laneSignal, orgAbort)

  let leaseLost = false
  const touchHeartbeat = async () => {
    const now = nowFn()
    const renewed = await renewIntakeVisitDayLease(dataSource, {
      orgId: org.id,
      holder,
      now,
      leaseMs,
    })
    if (!renewed) {
      leaseLost = true
      const err = new LostIntakeVisitDayLeaseError(org.id)
      if (!orgAbort.signal.aborted) orgAbort.abort(err)
      throw err
    }
    await touchVisitWindowOrgRunHeartbeat(dataSource, run.id, now)
  }

  const renewTimer = setInterval(() => {
    void touchHeartbeat().catch(() => {
      // Aborted via orgAbort above when lease is lost
    })
  }, renewMs)

  try {
    const ciphertext = candidate.connection.bearerTokenCiphertext
    if (ciphertext == null || ciphertext.length === 0) {
      throw new SunoAuthError('Missing Suno bearer token')
    }
    const token = await getOrgEhrBearerTokenPlaintext(encryptedFields, org.slug, ciphertext)
    if (token.length === 0) {
      throw new SunoAuthError('Missing Suno bearer token')
    }
    const client = input.createClient(token, orgAbort.signal)
    const syncResult = await syncOrgIntakeSubmissions({
      dataSource,
      orgId: org.id,
      runId: run.id,
      client,
      mode: 'incremental',
      retryBatchLimit: RETRY_UNLINKED_BATCH_LIMIT_VISIT_DAY,
      nowFn,
      signal: orgAbort.signal,
      onHeartbeat: touchHeartbeat,
    })

    await finishVisitWindowOrgRun(dataSource, run.id, {
      status: 'succeeded',
      finishedAt: nowFn(),
      recordsSeen: syncResult.seen,
      recordsWritten: syncResult.created,
      recordsSkipped: syncResult.skippedIncomplete,
    })

    const result: VisitDayIntakeOrgResult = {
      orgId: org.id,
      orgSlug: org.slug,
      status: 'succeeded',
      runSlug: run.slug,
      seen: syncResult.seen,
      created: syncResult.created,
    }
    await emitVisitWindowOrgTerminalAudit(dataSource, {
      ...result,
      sourceRef: VISIT_DAY_INTAKE_SOURCE_REF,
    })
    return result
  } catch (err) {
    const finishedAt = nowFn()
    if (leaseLost || err instanceof LostIntakeVisitDayLeaseError) {
      await finishVisitWindowOrgRun(dataSource, run.id, {
        status: 'interrupted',
        finishedAt,
        errorsSummary: { interrupted_reason: 'lost_lease' },
      })
      const result: VisitDayIntakeOrgResult = {
        orgId: org.id,
        orgSlug: org.slug,
        status: 'interrupted',
        runSlug: run.slug,
        skipReason: 'lost_lease',
      }
      await emitVisitWindowOrgTerminalAudit(dataSource, {
        ...result,
        sourceRef: VISIT_DAY_INTAKE_SOURCE_REF,
      })
      return result
    }

    if (isHarvestAbortError(err, orgAbort.signal)) {
      await finishVisitWindowOrgRun(dataSource, run.id, {
        status: 'interrupted',
        finishedAt,
        errorsSummary: { interrupted_reason: 'time_budget' },
      })
      const result: VisitDayIntakeOrgResult = {
        orgId: org.id,
        orgSlug: org.slug,
        status: 'skipped',
        runSlug: run.slug,
        skipReason: 'time-budget',
      }
      await emitVisitWindowOrgTerminalAudit(dataSource, {
        ...result,
        sourceRef: VISIT_DAY_INTAKE_SOURCE_REF,
      })
      return result
    }

    if (err instanceof SunoAuthError) {
      await recordVisitWindowAuthFailure(dataSource, candidate.connection.id, finishedAt)
    }

    const safeName = err instanceof Error ? err.name : 'Error'
    await finishVisitWindowOrgRun(dataSource, run.id, {
      status: 'failed',
      finishedAt,
      errorsSummary: { error_type: safeName },
    })
    console.error(
      `${VISIT_WINDOW_LOG_PREFIX} intake-lane org=${org.slug} status=failed errorType=${safeName}`,
    )
    const result: VisitDayIntakeOrgResult = {
      orgId: org.id,
      orgSlug: org.slug,
      status: 'failed',
      runSlug: run.slug,
      error: safeName,
    }
    await emitVisitWindowOrgTerminalAudit(dataSource, {
      ...result,
      sourceRef: VISIT_DAY_INTAKE_SOURCE_REF,
    })
    return result
  } finally {
    clearInterval(renewTimer)
    unlinkLaneAbort()
    unregisterInFlightIngest(run.id)
    try {
      await releaseIntakeVisitDayLease(dataSource, { orgId: org.id, holder })
    } catch (releaseErr) {
      console.error(`${VISIT_WINDOW_LOG_PREFIX} intake-lane lease-release-error`, releaseErr)
    }
  }
}

/**
 * Lane B: dedicated visit-day intake pull running alongside QVR-247's Lane A
 * inside `visitWindowRefreshJob.ts` (Bob item 3).
 *
 * - Reads Step 4's full `openCandidates` due roster filtered strictly to orgs
 *   with an active `cdr_intake_form_assignment` (never gated on `cdr_org_ingest_lease`).
 * - Uses dedicated `cdr_intake_visit_day_lease`, 60s budget (linked to outer 240s
 *   `tickSignal`), 10s launch reserve, and bounded concurrency of 2.
 */
export async function runVisitDayIntakeForDueOrgs(
  input: RunVisitDayIntakeInput,
): Promise<VisitDayIntakeOrgResult[]> {
  if (input.openCandidates.length === 0) return []

  const candidateOrgIds = input.openCandidates.map((c) => c.orgId)
  const activeAssignments = await input.dataSource.getRepository(CdrIntakeFormAssignment).find({
    where: {
      orgId: In(candidateOrgIds),
      deletedAt: IsNull(),
      activeMappingVersionId: Not(IsNull()),
    },
    select: { orgId: true },
  })
  const activeOrgIds = new Set(activeAssignments.map((a) => a.orgId))
  const eligibleCandidates = input.openCandidates.filter((c) => activeOrgIds.has(c.orgId))
  if (eligibleCandidates.length === 0) return []

  const budgetMs = input.budgetMs ?? VISIT_DAY_INTAKE_BUDGET_MS
  const launchReserveMs = input.launchReserveMs ?? VISIT_DAY_INTAKE_LAUNCH_RESERVE_MS
  const maxConcurrent = Math.max(1, input.maxConcurrent ?? INTAKE_VISIT_DAY_MAX_CONCURRENT)
  const leaseMs = input.leaseMs ?? INTAKE_VISIT_DAY_LEASE_MS
  const renewMs = input.renewMs ?? INTAKE_VISIT_DAY_RENEW_MS
  const deadlineMs = input.nowFn().getTime() + budgetMs

  const laneAbort = new AbortController()
  const unlinkTickAbort = linkAbortSignal(input.tickSignal, laneAbort)

  const laneTimer = setTimeout(() => {
    if (!laneAbort.signal.aborted) laneAbort.abort(new HarvestBudgetAbortedError())
  }, budgetMs)

  const createClient =
    input.createClient ??
    ((token: string, signal: AbortSignal) =>
      new SunoClient({
        baseUrl: getSunoApiBaseUrl(),
        token,
        signal,
      }))

  const results: VisitDayIntakeOrgResult[] = []
  let nextIndex = 0

  const worker = async (): Promise<void> => {
    while (nextIndex < eligibleCandidates.length) {
      const idx = nextIndex++
      const candidate = eligibleCandidates[idx]!
      const remainingMs = deadlineMs - input.nowFn().getTime()
      if (laneAbort.signal.aborted || remainingMs < launchReserveMs) {
        const skipped: VisitDayIntakeOrgResult = {
          orgId: candidate.orgId,
          orgSlug: candidate.org.slug,
          status: 'skipped',
          skipReason: 'time-budget',
        }
        await emitVisitWindowOrgTerminalAudit(input.dataSource, {
          ...skipped,
          sourceRef: VISIT_DAY_INTAKE_SOURCE_REF,
        })
        results.push(skipped)
        continue
      }
      const res = await runSingleOrgVisitDayIntake({
        dataSource: input.dataSource,
        encryptedFields: input.encryptedFields,
        candidate,
        holder: input.holder,
        nowFn: input.nowFn,
        laneSignal: laneAbort.signal,
        leaseMs,
        renewMs,
        createClient,
      })
      results.push(res)
    }
  }

  try {
    const workers = Array.from({ length: Math.min(maxConcurrent, eligibleCandidates.length) }, () =>
      worker(),
    )
    await Promise.all(workers)
    return results
  } finally {
    clearTimeout(laneTimer)
    unlinkTickAbort()
  }
}
