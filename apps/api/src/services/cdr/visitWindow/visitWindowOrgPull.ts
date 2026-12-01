import type { DataSource } from 'typeorm'
import { SunoAuthError } from '../../../cdr/adapters/suno/SunoClient'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { Org } from '../../../entities/Org'
import type { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import type { CdrHarvestService } from '../CdrHarvestService'
import { auditScheduledHarvestOrgTerminals } from '../eligibleAutoSyncConnections'
import { isHarvestAbortError } from '../harvestAbortOutcome'
import { OrgIngestBusyError } from '../ingestRunRegistry'
import { LostOrgIngestLeaseError } from '../orgIngestLease'
import {
  VISIT_WINDOW_CATCH_UP_SOURCE_REF,
  VISIT_WINDOW_TIER2_SOURCE_REF,
} from '../staleIngestRuns'
import {
  VISIT_WINDOW_LOG_PREFIX,
  type VisitWindowSkipReason,
  type VisitWindowTrigger,
} from './constants'
import { recordVisitWindowAuthFailure } from './schedulingRules'

/**
 * Caller-held per-practice lease passed into `runVisitWindowPullForOrg` (Bob #6/2, FLO247P-10).
 * QVR-247 supplies the shared 90s `cdr_org_ingest_lease`; QVR-221 supplies its own visit-day lock.
 */
export type VisitWindowHeldLease = {
  holder: string
  onHeartbeat: () => Promise<void>
}

export type VisitWindowOrgResult = {
  orgId: number
  orgSlug: string
  status: 'succeeded' | 'partial' | 'failed' | 'interrupted' | 'skipped'
  trigger: VisitWindowTrigger
  sourceRef: string
  runSlug?: string
  skipReason?: VisitWindowSkipReason | 'lost_lease'
  error?: string
  timeBudgetAborted?: boolean
}

export function sourceRefForVisitWindowTrigger(trigger: VisitWindowTrigger): string {
  return trigger === 'tier2' ? VISIT_WINDOW_TIER2_SOURCE_REF : VISIT_WINDOW_CATCH_UP_SOURCE_REF
}

function isTimeBudgetInterrupted(runRow: Pick<CdrIngestionRun, 'status' | 'errorsSummary'> | null): boolean {
  if (runRow == null || runRow.status !== 'interrupted') return false
  const summary = runRow.errorsSummary as { interrupted_reason?: unknown } | null
  return summary?.interrupted_reason === 'time_budget'
}

function hasAuthKindError(errorsSummary: unknown): boolean {
  if (errorsSummary == null || typeof errorsSummary !== 'object') return false
  const kindErrors = (errorsSummary as { kind_errors?: unknown }).kind_errors
  if (!Array.isArray(kindErrors)) return false
  return kindErrors.some((entry) => {
    if (entry == null || typeof entry !== 'object') return false
    const record = entry as { isAuthError?: unknown; httpStatus?: unknown }
    return (
      record.isAuthError === true ||
      record.httpStatus === 401 ||
      record.httpStatus === 403
    )
  })
}

async function emitOrgTerminalAudit(
  dataSource: DataSource,
  result: VisitWindowOrgResult,
): Promise<void> {
  await auditScheduledHarvestOrgTerminals(dataSource, [result], {
    logPrefix: VISIT_WINDOW_LOG_PREFIX,
  })
}

function classifyPullError(
  err: unknown,
  org: Pick<Org, 'id' | 'slug'>,
  sourceRef: string,
  trigger: VisitWindowTrigger,
  signal: AbortSignal,
): { result: VisitWindowOrgResult; isAuthError: boolean } {
  if (err instanceof LostOrgIngestLeaseError) {
    console.log(`${VISIT_WINDOW_LOG_PREFIX} org=${org.slug} status=skipped skip=lost_lease`)
    return {
      result: {
        orgId: org.id,
        orgSlug: org.slug,
        status: 'interrupted',
        trigger,
        sourceRef,
        skipReason: 'lost_lease',
      },
      isAuthError: false,
    }
  }
  if (err instanceof OrgIngestBusyError) {
    console.log(`${VISIT_WINDOW_LOG_PREFIX} org=${org.slug} status=skipped skip=already-running`)
    return {
      result: {
        orgId: org.id,
        orgSlug: org.slug,
        status: 'skipped',
        trigger,
        sourceRef,
        skipReason: 'already-running',
      },
      isAuthError: false,
    }
  }
  if (isHarvestAbortError(err, signal)) {
    // Never emit `interrupted` or `failed` tokens on budget abort (Flo Q3, BH247P-2).
    console.log(`${VISIT_WINDOW_LOG_PREFIX} org=${org.slug} status=skipped skip=time-budget`)
    return {
      result: {
        orgId: org.id,
        orgSlug: org.slug,
        status: 'skipped',
        trigger,
        sourceRef,
        skipReason: 'time-budget',
        timeBudgetAborted: true,
      },
      isAuthError: false,
    }
  }
  if (err instanceof SunoAuthError) {
    const safeMsg = `Suno auth error (HTTP ${err.status})`
    console.error(`${VISIT_WINDOW_LOG_PREFIX} org=${org.slug} status=failed reason=auth`)
    return {
      result: {
        orgId: org.id,
        orgSlug: org.slug,
        status: 'failed',
        trigger,
        sourceRef,
        error: safeMsg,
      },
      isAuthError: true,
    }
  }
  const safeName = err instanceof Error ? err.name : 'Error'
  console.error(`${VISIT_WINDOW_LOG_PREFIX} org=${org.slug} status=failed errorType=${safeName}`)
  return {
    result: {
      orgId: org.id,
      orgSlug: org.slug,
      status: 'failed',
      trigger,
      sourceRef,
      error: safeName,
    },
    isAuthError: false,
  }
}

/**
 * Shared single-practice visit-window pull entry point (QVR-247 + QVR-221 plug-in hook).
 * Caller owns acquiring and releasing the per-practice lock and supplies `heldLease`.
 */
export async function runVisitWindowPullForOrg(
  deps: {
    dataSource: DataSource
    harvestService: CdrHarvestService
  },
  opts: {
    org: Org
    connection: OrgEhrConnection
    sourceRef: string
    trigger: VisitWindowTrigger
    heldLease: VisitWindowHeldLease
    nowFn: () => Date
    signal: AbortSignal
    onAuthFailure?: () => void
  },
): Promise<VisitWindowOrgResult> {
  const { org, connection, sourceRef, trigger, heldLease, nowFn, signal } = opts
  try {
    const { runSlug } = await deps.harvestService.runHarvest(org.id, null, {
      mode: 'incremental',
      sourceRef,
      awaitCompletion: true,
      leaseHeldByCaller: true,
      importPendingFeedFiles: false,
      drainUntilEmpty: false,
      stopOnAuthError: true,
      skipLastSyncUpdateOnAbort: true,
      signal,
      now: nowFn,
      onHeartbeat: heldLease.onHeartbeat,
    })

    const runRow = await deps.dataSource.getRepository(CdrIngestionRun).findOne({
      where: { slug: runSlug },
    })

    if (isTimeBudgetInterrupted(runRow)) {
      console.log(
        `${VISIT_WINDOW_LOG_PREFIX} org=${org.slug} status=skipped skip=time-budget run=${runSlug}`,
      )
      const result: VisitWindowOrgResult = {
        orgId: org.id,
        orgSlug: org.slug,
        status: 'skipped',
        trigger,
        sourceRef,
        runSlug,
        skipReason: 'time-budget',
        timeBudgetAborted: true,
      }
      await emitOrgTerminalAudit(deps.dataSource, result)
      return result
    }

    const status = (runRow?.status ?? 'failed') as VisitWindowOrgResult['status']
    if (hasAuthKindError(runRow?.errorsSummary)) {
      await recordVisitWindowAuthFailure(deps.dataSource, connection.id, nowFn())
      opts.onAuthFailure?.()
    }

    if (status === 'failed') {
      console.error(`${VISIT_WINDOW_LOG_PREFIX} org=${org.slug} run=${runSlug} status=failed`)
    } else {
      console.log(
        `${VISIT_WINDOW_LOG_PREFIX} org=${org.slug} run=${runSlug} status=${status}` +
          ` seen=${runRow?.recordsSeen ?? 0} written=${runRow?.recordsWritten ?? 0}`,
      )
    }

    const result: VisitWindowOrgResult = {
      orgId: org.id,
      orgSlug: org.slug,
      status,
      trigger,
      sourceRef,
      runSlug,
    }
    await emitOrgTerminalAudit(deps.dataSource, result)
    return result
  } catch (err) {
    const { result, isAuthError } = classifyPullError(err, org, sourceRef, trigger, signal)
    if (isAuthError) {
      await recordVisitWindowAuthFailure(deps.dataSource, connection.id, nowFn())
      opts.onAuthFailure?.()
    }
    await emitOrgTerminalAudit(deps.dataSource, result)
    return result
  }
}
