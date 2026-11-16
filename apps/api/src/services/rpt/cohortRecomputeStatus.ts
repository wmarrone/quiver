import type { PatientCohortRecomputeStatus } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { COHORT_RECOMPUTE_WORK_KIND } from '../workQueue/scheduledWorkPayload'
import { cohortRecomputeInstant } from './cohortRecomputeClock'
import { lockHeldBy, readCohortRecomputeLock } from './cohortRecomputeLock'
import { parseCohortPayload, readCohortCompletion } from './cohortRecomputeRun'

type WorkStatusRow = {
  slug: string
  status: string
  outcome: string | null
  payloadJson: unknown
}

function asDerivedStatus(value: string): PatientCohortRecomputeStatus['status'] {
  switch (value) {
    case 'pending':
    case 'running':
    case 'succeeded':
    case 'failed':
    case 'interrupted':
      return value
    default:
      throw new Error('Unknown cohort work status')
  }
}

/**
 * Derived status for this kind. `orgId` is the server-side principal org or
 * the work row's org, never a value from the request. Succeeded only when
 * the work row and the completion both say so. A pending or running row
 * whose lock is not this run's holder is interrupted. The reader does not
 * write the work row.
 */
export async function readCohortRecomputeStatus(
  dataSource: DataSource,
  orgId: number,
  slug: string,
): Promise<PatientCohortRecomputeStatus | null> {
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

  const payload = parseCohortPayload(row.payloadJson)
  const completion = await readCohortCompletion(dataSource, orgId, slug)
  const completionSucceeded = completion?.outcome === 'succeeded'
  let status = row.status

  if (status === 'succeeded' && !completionSucceeded) {
    status = 'failed'
  } else if ((status === 'pending' || status === 'running') && !completionSucceeded) {
    const holder = payload?.lockHolder ?? null
    const lock = await readCohortRecomputeLock(dataSource, orgId)
    const now = await cohortRecomputeInstant(dataSource)
    if (holder == null || !lockHeldBy(lock, holder, now)) status = 'interrupted'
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
