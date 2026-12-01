import type { DataSource } from 'typeorm'
import type { HarvestState, IncrementalHarvestKind } from '@quiver/types'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import type { HarvestKindErrorRecord } from './harvestKindError'
import { mergeIncrementalState, mergePendingNestedPolicyPatientEhrIds } from './harvestState'
import { LostOrgIngestLeaseError } from './orgIngestLease'

/** Sentinel thrown inside `CdrHarvestService` when a visit-window time budget aborts the run. */
export class HarvestBudgetAbortedError extends Error {
  constructor(message = 'Harvest aborted by time budget') {
    super(message)
    this.name = 'HarvestBudgetAbortedError'
  }
}

export function isHarvestAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (err instanceof LostOrgIngestLeaseError) return false
  if (signal?.reason instanceof LostOrgIngestLeaseError) return false
  if (err instanceof HarvestBudgetAbortedError) return true
  if (err instanceof Error && err.name === 'AbortError') return true
  return signal?.aborted === true
}

export function throwIfHarvestSignalAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return
  if (signal.reason instanceof LostOrgIngestLeaseError) {
    throw signal.reason
  }
  throw new HarvestBudgetAbortedError()
}

export function shouldStopHarvestForAuthError(
  kindError: HarvestKindErrorRecord,
  stopOnAuthError?: boolean,
): boolean {
  return stopOnAuthError === true && kindError.isAuthError === true
}

export type BudgetAbortSummaries = {
  seen: Record<string, number>
  written: Record<string, number>
  created: Record<string, number>
  updated: Record<string, number>
  unchanged: Record<string, number>
  skipped: Record<string, number>
}

function sumRecordValues(record: Record<string, number>): number {
  let total = 0
  for (const v of Object.values(record)) total += v
  return total
}

/**
 * Finalizes a budget-aborted harvest: persists watermarks ONLY for cleanly completed
 * kinds, closes `cdr_ingestion_run` as `interrupted` (`interrupted_reason: 'time_budget'`),
 * and leaves `lastSyncStatus` / `lastSyncAt` / `lastSyncRunId` / scheduled fields untouched.
 * Emits zero stdout/stderr tokens so `cdr_harvest_failed` never pages on budget aborts.
 */
export async function finalizeBudgetAbortedHarvest(opts: {
  dataSource: DataSource
  runId: string
  connectionId: number
  mode: string
  profile: string
  runStartedAt: string
  harvestState: HarvestState | null
  kindsSucceeded: ReadonlySet<IncrementalHarvestKind>
  policyListWasUnscoped: boolean
  kindErrors: readonly HarvestKindErrorRecord[]
  summaries: BudgetAbortSummaries
  now?: Date
}): Promise<void> {
  const now = opts.now ?? new Date()
  let nextHarvestState = opts.harvestState
  for (const kind of opts.kindsSucceeded) {
    nextHarvestState = mergeIncrementalState(nextHarvestState, kind, opts.runStartedAt)
  }
  if (opts.kindsSucceeded.has('patient_policy') && opts.policyListWasUnscoped) {
    nextHarvestState = mergePendingNestedPolicyPatientEhrIds(nextHarvestState, [])
  }

  await opts.dataSource.transaction(async (manager) => {
    await manager.getRepository(CdrIngestionRun).update(opts.runId, {
      finishedAt: now,
      status: 'interrupted',
      recordsSeen: sumRecordValues(opts.summaries.seen),
      recordsWritten: sumRecordValues(opts.summaries.written),
      recordsSkipped: sumRecordValues(opts.summaries.skipped),
      errorsSummary: {
        harvest_mode: opts.mode,
        ...(opts.profile === 'metadata' ? { harvest_profile: 'metadata' } : {}),
        interrupted_reason: 'time_budget',
        records_seen_by_kind: opts.summaries.seen,
        records_written_by_kind: opts.summaries.written,
        records_created_by_kind: opts.summaries.created,
        records_updated_by_kind: opts.summaries.updated,
        records_unchanged_by_kind: opts.summaries.unchanged,
        records_skipped_by_kind: opts.summaries.skipped,
        kind_errors: [...opts.kindErrors],
        kinds_succeeded: [...opts.kindsSucceeded],
      },
    })

    if (nextHarvestState != null) {
      await manager.getRepository(OrgEhrConnection).update(opts.connectionId, {
        harvestState: nextHarvestState as object,
      })
    }
  })
}
