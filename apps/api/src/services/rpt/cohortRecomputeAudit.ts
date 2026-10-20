import type { DataSource } from 'typeorm'
import type { Request } from 'express'
import { getAuthSystemAuditOrgId, getEnvName } from '../../config/env'
import { appendAuditEvent, type AuditLogEvent } from '../audit/AuditLogWriter'
import { requireAuditLog } from '../audit/requireAuditLog'
import type { Principal } from '../../types/principal'

export const COHORT_RECOMPUTE_ACTIONS = {
  intent: 'RPT_PATIENT_COHORTS_RECOMPUTE_INTENT',
  completed: 'RPT_PATIENT_COHORTS_RECOMPUTE_COMPLETED',
  skipped: 'RPT_PATIENT_COHORTS_RECOMPUTE_SKIPPED',
} as const

export const COHORT_RECOMPUTE_RESOURCE_TYPE = 'rpt_org_monthly_cohort_materialized'

const PAIRED_KEYS = new Set([
  'runSlug',
  'from',
  'to',
  'orgId',
  'oldVersion',
  'newVersion',
  'environment',
  'commitSha',
  'outcome',
  'reason',
  'systemActor',
  'monthsVisited',
  'rowsDeleted',
  'rowsInserted',
  'workerCommitSha',
])

const SKIP_KEYS = new Set(['from', 'to', 'orgId', 'environment', 'reason', 'systemActor'])

const PATIENT_KEYS = new Set([
  'patient',
  'patientId',
  'patientIds',
  'patientSlug',
  'patientName',
  'patients',
  'name',
  'dob',
  'dateOfBirth',
  'mrn',
])

export class CohortAuditDetailsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CohortAuditDetailsError'
  }
}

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
}

export type CohortCompletionDetails = CohortRunDetails & {
  outcome: 'succeeded' | 'failed'
  monthsVisited: number
  rowsDeleted: number
  rowsInserted: number
  reason?: string
  workerCommitSha?: string | null
}

export function nightlyCohortSystemActor(): string {
  return `vcp-nightly:${getEnvName()}`
}

export function workQueuePrecomputeSystemActor(): string {
  return `work-queue:vcp.precompute:${getEnvName()}`
}

export function assertCohortAuditDetails(
  details: Record<string, unknown>,
  kind: 'paired' | 'skip',
): void {
  if (Object.prototype.hasOwnProperty.call(details, 'lockHolder')) {
    throw new CohortAuditDetailsError('cohort audit details reject lockHolder')
  }
  const allowed = kind === 'skip' ? SKIP_KEYS : PAIRED_KEYS
  for (const key of Object.keys(details)) {
    if (PATIENT_KEYS.has(key) || !allowed.has(key)) {
      throw new CohortAuditDetailsError(`cohort audit details reject ${key}`)
    }
  }
  if (kind === 'paired' && typeof details.runSlug !== 'string') {
    throw new CohortAuditDetailsError('cohort audit details require runSlug')
  }
}

function detailsRecord(details: object, kind: 'paired' | 'skip'): Record<string, unknown> {
  const record = { ...details } as Record<string, unknown>
  if (record.systemActor === undefined) delete record.systemActor
  if (record.reason === undefined) delete record.reason
  if (record.workerCommitSha === undefined) delete record.workerCommitSha
  assertCohortAuditDetails(record, kind)
  return record
}

async function insertJobAudit(
  dataSource: DataSource,
  action: string,
  orgId: number,
  identity: CohortAuditIdentity,
  details: Record<string, unknown>,
): Promise<void> {
  await appendAuditEvent(dataSource, {
    action,
    actorUserId: identity.actorUserId,
    actorOrgId: identity.actorOrgId,
    effectiveOrgId: identity.effectiveOrgId,
    actingAsUserId: identity.actingAsUserId,
    resourceType: COHORT_RECOMPUTE_RESOURCE_TYPE,
    resourceId: orgId,
    details,
    ipAddress: '127.0.0.1',
    requestPath: '/internal/cohort-recompute',
    requestMethod: 'JOB',
  })
}

export async function writeCohortIntentHttp(
  req: Request,
  principal: Principal,
  orgId: number,
  details: CohortRunDetails,
): Promise<void> {
  const record = detailsRecord(details, 'paired')
  const event: AuditLogEvent = {
    action: COHORT_RECOMPUTE_ACTIONS.intent,
    resourceType: COHORT_RECOMPUTE_RESOURCE_TYPE,
    resourceId: orgId,
    details: record,
  }
  await requireAuditLog(req, event, principal)
}

export async function writeCohortIntentJob(
  dataSource: DataSource,
  orgId: number,
  identity: CohortAuditIdentity,
  details: CohortRunDetails,
): Promise<void> {
  await insertJobAudit(
    dataSource,
    COHORT_RECOMPUTE_ACTIONS.intent,
    orgId,
    identity,
    detailsRecord({ ...details, systemActor: identity.systemActor }, 'paired'),
  )
}

export async function writeCohortCompletion(
  dataSource: DataSource,
  orgId: number,
  identity: CohortAuditIdentity,
  details: CohortCompletionDetails,
): Promise<void> {
  await insertJobAudit(
    dataSource,
    COHORT_RECOMPUTE_ACTIONS.completed,
    orgId,
    identity,
    detailsRecord({ ...details, systemActor: identity.systemActor }, 'paired'),
  )
}

export async function writeCohortSkip(
  dataSource: DataSource,
  orgId: number,
  identity: CohortAuditIdentity,
  details: { from: string; to: string; environment: string },
): Promise<void> {
  const systemActor = identity.systemActor
  const unattended = identity.actorUserId == null
  if (unattended && (systemActor == null || systemActor.length === 0)) {
    throw new CohortAuditDetailsError('cohort skip audit requires systemActor')
  }
  const namedActor = systemActor != null && systemActor.length > 0 ? systemActor : undefined
  await insertJobAudit(
    dataSource,
    COHORT_RECOMPUTE_ACTIONS.skipped,
    orgId,
    unattended ? { ...identity, actorUserId: null } : identity,
    detailsRecord(
      {
        from: details.from,
        to: details.to,
        orgId,
        environment: details.environment,
        reason: 'lock_held',
        ...(namedActor != null ? { systemActor: namedActor } : {}),
      },
      'skip',
    ),
  )
}

export async function cohortCompletionExists(
  dataSource: DataSource,
  runSlug: string,
): Promise<boolean> {
  const rows = (await dataSource.query(
    `
    SELECT id FROM audit_log
    WHERE action = ?
      AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.runSlug')) = ?
    LIMIT 1
    `,
    [COHORT_RECOMPUTE_ACTIONS.completed, runSlug],
  )) as unknown[]
  return rows.length > 0
}

export async function writeCohortCompletionIfAbsent(
  dataSource: DataSource,
  orgId: number,
  identity: CohortAuditIdentity,
  details: CohortCompletionDetails,
): Promise<boolean> {
  if (await cohortCompletionExists(dataSource, details.runSlug)) return false
  await writeCohortCompletion(dataSource, orgId, identity, details)
  return true
}

export function systemAuditIdentity(
  effectiveOrgId: number,
  systemActor: string | undefined,
  actorUserId: number | null,
  actingAsUserId: number | null,
): CohortAuditIdentity {
  return {
    actorUserId,
    actorOrgId: getAuthSystemAuditOrgId(),
    effectiveOrgId,
    actingAsUserId,
    ...(systemActor != null && systemActor.length > 0 ? { systemActor } : {}),
  }
}
