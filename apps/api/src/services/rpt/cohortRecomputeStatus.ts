import type { DataSource } from 'typeorm'
import { COHORT_RECOMPUTE_ACTIONS } from './cohortRecomputeAudit'
import { cohortRecomputeNow, instantMs } from './cohortRecomputeClock'
import { readCohortRecomputeLock } from './cohortRecomputeLock'
import { cohortRecomputePayloadSchema } from '../workQueue/scheduledWorkPayload'
import { COHORT_RECOMPUTE_WORK_KIND } from '../workQueue/scheduledWorkQueue'

export type CohortRecomputeStatusBody = {
  slug: string
  status: 'pending' | 'running' | 'succeeded' | 'failed' | 'interrupted'
  outcome: string | null
  monthsVisited: number | null
  rowsDeleted: number | null
  rowsInserted: number | null
}

type WorkStatusRow = {
  slug: string
  status: string
  outcome: string | null
  payloadJson: unknown
}

function asDerivedStatus(value: string): CohortRecomputeStatusBody['status'] {
  if (
    value === 'pending' ||
    value === 'running' ||
    value === 'succeeded' ||
    value === 'failed' ||
    value === 'interrupted'
  ) {
    return value
  }
  return 'failed'
}

function parsePayload(raw: unknown): unknown {
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as unknown
    } catch {
      return null
    }
  }
  return raw
}

/**
 * Derived status for this kind. Succeeded only when the work row and the
 * completion both say so. A pending or running row whose lock is not this
 * run's holder is interrupted. The reader does not write the work row.
 */
export async function readCohortRecomputeStatus(
  dataSource: DataSource,
  orgId: number,
  slug: string,
): Promise<CohortRecomputeStatusBody | null> {
  const rows = (await dataSource.query(
    `
    SELECT slug, status, outcome, payload_json AS payloadJson
    FROM scheduled_work_item
    WHERE slug = ? AND org_id = ? AND kind = ?
    LIMIT 1
    `,
    [slug, orgId, COHORT_RECOMPUTE_WORK_KIND],
  )) as WorkStatusRow[]
  const row = rows[0]
  if (row == null) return null

  const payload = cohortRecomputePayloadSchema.safeParse(parsePayload(row.payloadJson))
  const completion = await readCompletion(dataSource, slug)
  const completionSucceeded = completion?.outcome === 'succeeded'
  let status = row.status

  if (status === 'succeeded' && !completionSucceeded) {
    status = 'failed'
  } else if ((status === 'pending' || status === 'running') && !completionSucceeded) {
    const holder = payload.success ? payload.data.lockHolder : null
    const lock = await readCohortRecomputeLock(dataSource, orgId)
    const now = cohortRecomputeNow() ?? new Date(instantMs())
    const held =
      holder != null &&
      lock != null &&
      lock.holder === holder &&
      lock.expiresAt.getTime() > now.getTime()
    if (!held) status = 'interrupted'
  }

  return {
    slug: row.slug,
    status: asDerivedStatus(status),
    outcome: row.outcome,
    monthsVisited: completion?.monthsVisited ?? null,
    rowsDeleted: completion?.rowsDeleted ?? null,
    rowsInserted: completion?.rowsInserted ?? null,
  }
}

async function readCompletion(
  dataSource: DataSource,
  runSlug: string,
): Promise<{
  outcome: string
  monthsVisited: number
  rowsDeleted: number
  rowsInserted: number
} | null> {
  const rows = (await dataSource.query(
    `
    SELECT details FROM audit_log
    WHERE action = ?
      AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.runSlug')) = ?
    LIMIT 1
    `,
    [COHORT_RECOMPUTE_ACTIONS.completed, runSlug],
  )) as Array<{ details: unknown }>
  const raw = rows[0]?.details
  const details =
    typeof raw === 'string'
      ? (JSON.parse(raw) as Record<string, unknown>)
      : (raw as Record<string, unknown> | undefined)
  if (details == null || typeof details.outcome !== 'string') return null
  return {
    outcome: details.outcome,
    monthsVisited: numberOrZero(details.monthsVisited),
    rowsDeleted: numberOrZero(details.rowsDeleted),
    rowsInserted: numberOrZero(details.rowsInserted),
  }
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
