import { generateSlug } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { DEFINITION_VERSION } from '@quiver/definitions'
import { getCommitSha, getEnvName } from '../../config/env'
import { LostOrgIngestLeaseError } from '../cdr/orgIngestLease'
import { CohortFenceLostError } from '../rpt/cohortRecomputeLock'
import { withCohortRecomputeLease } from '../rpt/cohortRecomputeLease'
import {
  writeCohortCompletionIfAbsent,
  writeCohortIntentJob,
  writeCohortSkip,
  type CohortAuditIdentity,
} from '../rpt/cohortRecomputeAudit'
import { calendarMonthKey, type CalendarMonth } from '../rpt/rptProviderHoursService'
import { KPI_HISTORY_COMPUTATION_VERSION } from '../kpiHistory/kpiHistoryVersions'
import { writeMonthlyKpiHistory } from '../kpiHistory/writeMonthlyKpiHistory'
import { lastCompletedMonthEnd } from './vcpTrailingWindow'
import {
  clearRecomputing,
  markRecomputed,
  markRecomputing,
  readRevision,
} from './concessionMappingRevision'
import { writeOrgPlannerMetricSnapshot } from './vcpPlannerMetricSnapshot'

export type ConcessionRebuildResult = {
  rewrote: boolean
  reason?: 'lock_held' | 'incomplete' | 'fence_lost'
}

function lastClosedMonth(asOf: Date): CalendarMonth {
  const end = lastCompletedMonthEnd(asOf)
  return { year: end.getUTCFullYear(), month: end.getUTCMonth() + 1 }
}

function monthIndex(month: CalendarMonth): number {
  return month.year * 12 + month.month
}

async function storedMonths(
  dataSource: DataSource,
  orgId: number,
  through: CalendarMonth,
): Promise<{ from: CalendarMonth; to: CalendarMonth; required: Set<string> }> {
  const rows = (await dataSource.query(
    `
    SELECT DISTINCT year, month
      FROM rpt_org_location_monthly_kpi_snapshot
     WHERE org_id = ?
    `,
    [orgId],
  )) as Array<{ year: number | string; month: number | string }>
  const required = new Set<string>()
  let oldest: CalendarMonth | null = null
  const limit = monthIndex(through)
  for (const row of rows) {
    const point = { year: Number(row.year), month: Number(row.month) }
    if (!Number.isInteger(point.year) || !Number.isInteger(point.month)) continue
    if (monthIndex(point) > limit) continue
    const key = calendarMonthKey(point.year, point.month)
    required.add(key)
    if (oldest == null || monthIndex(point) < monthIndex(oldest)) oldest = point
  }
  return { from: oldest ?? through, to: through, required }
}

/**
 * Rewrite stored KPI-history months and the planner snapshot at one mapping
 * revision. Does not rebuild cohorts or hours, and does not call the guarded runner.
 *
 * Full-row rewrite is the accepted tradeoff in engineering-standards R0: one
 * gather per edit, coalesced by the queue. Revisit when a rebuild exceeds 30
 * minutes, an org edits more than a few times a day, or the nightly dirty-org
 * log shows the queue cannot keep up.
 */
export async function rebuildConcessionHistory(input: {
  dataSource: DataSource
  orgId: number
  receiptSlug: string
  identity: CohortAuditIdentity
  throwIfLostLease?: () => void
  now?: Date
}): Promise<ConcessionRebuildResult> {
  const now = input.now ?? new Date()
  const closed = lastClosedMonth(now)
  const revision = await readRevision(input.dataSource, input.orgId)
  const range = await storedMonths(input.dataSource, input.orgId, closed)
  const runSlug = generateSlug()
  const detailsBase = {
    runSlug,
    from: calendarMonthKey(range.from.year, range.from.month),
    to: calendarMonthKey(range.to.year, range.to.month),
    orgId: input.orgId,
    oldVersion: KPI_HISTORY_COMPUTATION_VERSION,
    newVersion: KPI_HISTORY_COMPUTATION_VERSION,
    environment: getEnvName(),
    commitSha: getCommitSha(),
    revision: revision.currentRevision,
    receiptSlug: input.receiptSlug,
    ...(input.identity.systemActor != null ? { systemActor: input.identity.systemActor } : {}),
  }

  const leased = await withCohortRecomputeLease({
    dataSource: input.dataSource,
    orgId: input.orgId,
    throwIfLostLease: input.throwIfLostLease,
    run: async (lease) => {
      await writeCohortIntentJob(input.dataSource, input.orgId, input.identity, detailsBase)
      const held = await lease.confirmHeld()
      if (!held) {
        await failedCompletion(input, detailsBase, 'lost_lease')
        return { rewrote: false, reason: 'fence_lost' as const }
      }
      await markRecomputing(input.dataSource, input.orgId, revision.currentRevision)
      try {
        const monthsWritten = new Set<string>()
        let snapshotRows = 0
        if (range.required.size > 0) {
          snapshotRows += await writeMonthlyKpiHistory(
            input.dataSource,
            input.orgId,
            range.from,
            range.to,
            lease.holder,
            lease.throwIfStopped,
            { computation: KPI_HISTORY_COMPUTATION_VERSION, definition: DEFINITION_VERSION },
            { mappingRevision: revision.currentRevision, monthsWritten },
          )
        }
        snapshotRows += await writeOrgPlannerMetricSnapshot(
          input.dataSource,
          input.orgId,
          now,
          lease.throwIfStopped,
          { holder: lease.holder },
          { mappingRevision: revision.currentRevision },
        )
        const complete = [...range.required].every((key) => monthsWritten.has(key))
        if (!complete) {
          await failedCompletion(input, detailsBase, 'incomplete', {
            monthsVisited: monthsWritten.size,
            snapshotRows,
          })
          return { rewrote: false, reason: 'incomplete' as const }
        }
        const wrote = await writeCohortCompletionIfAbsent(
          input.dataSource,
          input.orgId,
          input.identity,
          {
            ...detailsBase,
            outcome: 'succeeded',
            monthsVisited: monthsWritten.size,
            rowsDeleted: 0,
            rowsInserted: snapshotRows,
            snapshotRows,
          },
        )
        if (!wrote) return { rewrote: false, reason: 'incomplete' as const }
        await markRecomputed(input.dataSource, input.orgId, revision.currentRevision)
        return { rewrote: true }
      } catch (err) {
        if (err instanceof CohortFenceLostError || err instanceof LostOrgIngestLeaseError) {
          await failedCompletion(input, detailsBase, 'lost_lease')
          return { rewrote: false, reason: 'fence_lost' as const }
        }
        throw err
      }
    },
  })

  if (!leased.acquired) {
    await writeCohortSkip(input.dataSource, input.orgId, input.identity, {
      from: detailsBase.from,
      to: detailsBase.to,
      environment: detailsBase.environment,
    })
    return { rewrote: false, reason: 'lock_held' }
  }
  return leased.result
}

async function failedCompletion(
  input: { dataSource: DataSource; orgId: number; identity: CohortAuditIdentity },
  detailsBase: {
    runSlug: string
    from: string
    to: string
    orgId: number
    oldVersion: number
    newVersion: number
    environment: string
    commitSha: string | null
    revision: number
    receiptSlug: string
    systemActor?: string
  },
  reason: string,
  counts?: { monthsVisited?: number; snapshotRows?: number },
): Promise<void> {
  await clearRecomputing(input.dataSource, input.orgId)
  const snapshotRows = counts?.snapshotRows
  await writeCohortCompletionIfAbsent(input.dataSource, input.orgId, input.identity, {
    ...detailsBase,
    outcome: 'failed',
    reason,
    monthsVisited: counts?.monthsVisited ?? 0,
    rowsDeleted: 0,
    rowsInserted: snapshotRows ?? 0,
    ...(snapshotRows == null ? {} : { snapshotRows }),
  })
}

export async function rebuildConcessionHistorySafely(
  input: Parameters<typeof rebuildConcessionHistory>[0],
): Promise<ConcessionRebuildResult> {
  try {
    return await rebuildConcessionHistory(input)
  } catch (err) {
    if (err instanceof CohortFenceLostError || err instanceof LostOrgIngestLeaseError) {
      return { rewrote: false, reason: 'fence_lost' }
    }
    throw err
  }
}
