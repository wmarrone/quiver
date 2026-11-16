import type { DataSource } from 'typeorm'
import { getAuthSystemAuditOrgId, getEnvName } from '../../config/env'
import { appendAuditEvent, type AuditLogEvent } from '../audit/AuditLogWriter'
import {
  COHORT_RECOMPUTE_ACTIONS,
  COHORT_RECOMPUTE_RESOURCE_TYPE,
  readCohortCompletion,
  type CohortAuditIdentity,
  type CohortCompletionDetails,
  type CohortRunDetails,
} from './cohortRecomputeRun'

export {
  COHORT_RECOMPUTE_ACTIONS,
  COHORT_RECOMPUTE_RESOURCE_TYPE,
  type CohortAuditIdentity,
  type CohortCompletionDetails,
  type CohortRunDetails,
} from './cohortRecomputeRun'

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
  'snapshotRows',
  'workerCommitSha',
  'start',
  'receiptSlug',
  'taskId',
  'revision',
])

const SKIP_KEYS = new Set(['from', 'to', 'orgId', 'environment', 'reason', 'systemActor'])

export class CohortAuditDetailsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CohortAuditDetailsError'
  }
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
  const allowed = kind === 'skip' ? SKIP_KEYS : PAIRED_KEYS
  for (const key of Object.keys(details)) {
    if (!allowed.has(key)) {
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
  if (record.snapshotRows === undefined) delete record.snapshotRows
  if (record.start === undefined) delete record.start
  if (record.receiptSlug === undefined) delete record.receiptSlug
  if (record.taskId === undefined) delete record.taskId
  if (record.revision === undefined) delete record.revision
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

/** The controller passes this event to requireAuditLog. This module does not see the request. */
export function cohortIntentEvent(orgId: number, details: CohortRunDetails): AuditLogEvent {
  return {
    action: COHORT_RECOMPUTE_ACTIONS.intent,
    resourceType: COHORT_RECOMPUTE_RESOURCE_TYPE,
    resourceId: orgId,
    details: detailsRecord(details, 'paired'),
  }
}

function assertAttendedOrSystem(identity: CohortAuditIdentity): void {
  if (
    identity.actorUserId == null &&
    (identity.systemActor == null || identity.systemActor.length === 0)
  ) {
    throw new CohortAuditDetailsError('cohort audit requires an actor or systemActor')
  }
}

export async function writeCohortIntentJob(
  dataSource: DataSource,
  orgId: number,
  identity: CohortAuditIdentity,
  details: CohortRunDetails,
): Promise<void> {
  assertAttendedOrSystem(identity)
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
  assertAttendedOrSystem(identity)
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

export async function writeCohortCompletionIfAbsent(
  dataSource: DataSource,
  orgId: number,
  identity: CohortAuditIdentity,
  details: CohortCompletionDetails,
): Promise<boolean> {
  if ((await readCohortCompletion(dataSource, orgId, details.runSlug)) != null) return false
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
