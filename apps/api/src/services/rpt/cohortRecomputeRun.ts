import type { DataSource } from 'typeorm'
import {
  cohortRecomputePayloadSchema,
  type CohortRecomputePayload,
} from '../workQueue/scheduledWorkPayload'

export const COHORT_RECOMPUTE_ACTIONS = {
  intent: 'RPT_PATIENT_COHORTS_RECOMPUTE_INTENT',
  completed: 'RPT_PATIENT_COHORTS_RECOMPUTE_COMPLETED',
  skipped: 'RPT_PATIENT_COHORTS_RECOMPUTE_SKIPPED',
} as const

export const COHORT_RECOMPUTE_RESOURCE_TYPE = 'rpt_org_monthly_cohort_materialized'

export type CohortAuditIdentity = {
  actorUserId: number | null
  actorOrgId: number
  effectiveOrgId: number
  actingAsUserId: number | null
  systemActor?: string
}

export type CohortRunDetails = {
  runSlug: string
  from: string
  to: string
  orgId: number
  oldVersion: number
  newVersion: number
  environment: string
  commitSha: string | null
  systemActor?: string
  /** `scheduled` for the no-argument nightly job. `manual` for every other writer. */
  start?: 'scheduled' | 'manual'
  receiptSlug?: string
  /** ECS task id. Null when the job is not on ECS. Never an account id. */
  taskId?: string | null
  revision?: number
}

export type CohortCompletionDetails = CohortRunDetails & {
  outcome: 'succeeded' | 'failed'
  monthsVisited: number
  rowsDeleted: number
  rowsInserted: number
  snapshotRows?: number
  reason?: string
  workerCommitSha?: string | null
}

export type CohortCompletionRow = {
  outcome: string
  monthsVisited: number
  rowsDeleted: number
  rowsInserted: number
}

export function parsePayloadJson(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

export function payloadFromRun(
  holder: string,
  identity: CohortAuditIdentity,
  details: CohortRunDetails,
): CohortRecomputePayload {
  return {
    lockHolder: holder,
    from: details.from,
    to: details.to,
    actorUserId: identity.actorUserId,
    actorOrgId: identity.actorOrgId,
    effectiveOrgId: identity.effectiveOrgId,
    actingAsUserId: identity.actingAsUserId,
    oldVersion: details.oldVersion,
    newVersion: details.newVersion,
    environment: details.environment,
    commitSha: details.commitSha,
    runSlug: details.runSlug,
  }
}

export function runFromPayload(
  payload: CohortRecomputePayload,
  orgId: number,
): { identity: CohortAuditIdentity; details: CohortRunDetails; holder: string } {
  return {
    holder: payload.lockHolder,
    identity: {
      actorUserId: payload.actorUserId,
      actorOrgId: payload.actorOrgId,
      effectiveOrgId: payload.effectiveOrgId,
      actingAsUserId: payload.actingAsUserId,
    },
    details: {
      runSlug: payload.runSlug,
      from: payload.from,
      to: payload.to,
      orgId,
      oldVersion: payload.oldVersion,
      newVersion: payload.newVersion,
      environment: payload.environment,
      commitSha: payload.commitSha,
    },
  }
}

export function failedCompletionFromPayload(
  payload: CohortRecomputePayload,
  orgId: number,
  reason: string,
): { identity: CohortAuditIdentity; completion: CohortCompletionDetails } {
  const run = runFromPayload(payload, orgId)
  return {
    identity: run.identity,
    completion: {
      ...run.details,
      outcome: 'failed',
      reason,
      monthsVisited: 0,
      rowsDeleted: 0,
      rowsInserted: 0,
    },
  }
}

export function parseCohortPayload(raw: unknown): CohortRecomputePayload | null {
  const parsed = cohortRecomputePayloadSchema.safeParse(parsePayloadJson(raw))
  return parsed.success ? parsed.data : null
}

/**
 * Latest completion for one org and one run.
 * `orgId` is the server-side principal org or the work row's org, stored as
 * `resource_id`. The statement uses IX_audit_resource_type_id_created.
 */
export const COHORT_COMPLETION_LOOKUP_SQL = `
SELECT details FROM audit_log
WHERE resource_type = ?
  AND resource_id = ?
  AND action = ?
  AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.runSlug')) = ?
ORDER BY id DESC
LIMIT 1
`

export async function readCohortCompletion(
  dataSource: DataSource,
  orgId: number,
  runSlug: string,
): Promise<CohortCompletionRow | null> {
  const rows = (await dataSource.query(COHORT_COMPLETION_LOOKUP_SQL, [
    COHORT_RECOMPUTE_RESOURCE_TYPE,
    orgId,
    COHORT_RECOMPUTE_ACTIONS.completed,
    runSlug,
  ])) as Array<{ details: unknown }>
  const details = parseDetails(rows[0]?.details)
  if (details == null || typeof details.outcome !== 'string') return null
  return {
    outcome: details.outcome,
    monthsVisited: numberOrZero(details.monthsVisited),
    rowsDeleted: numberOrZero(details.rowsDeleted),
    rowsInserted: numberOrZero(details.rowsInserted),
  }
}

function parseDetails(raw: unknown): Record<string, unknown> | null {
  if (raw == null) return null
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown
      return parsed != null && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : null
    } catch {
      return null
    }
  }
  return typeof raw === 'object' ? (raw as Record<string, unknown>) : null
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
