import type { DataSource } from 'typeorm'
import type { EncryptedFieldService } from '../crypto/EncryptedFieldService'
import type { SecretsLoader } from '../secrets/SecretsLoader'
import { In } from 'typeorm'
import type { VisitDateRecomputePayload } from '@quiver/types'
import { Location } from '../../entities/Location'
import { getAuthSystemAuditOrgId } from '../../config/env'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import { backfillVisitAnchorDates } from '../vcp/backfillVisitAnchorDates'
import { precomputeAllOrgs } from '../vcp/precomputeVcpPlanner'
import { workQueuePrecomputeSystemActor } from '../rpt/cohortRecomputeAudit'
import { runGuardedCohortRecompute } from '../rpt/runGuardedCohortRecompute'
import { cohortRecomputePayloadSchema } from './scheduledWorkPayload'
import { enqueueScheduledWork } from './scheduledWorkQueue'
import {
  isScheduledWorkKind,
  parseVisitDatePayload,
  sanitizeWorkErrorCode,
} from './scheduledWorkPayload'
import type { ClaimedWorkItem } from './scheduledWorkQueue'

export type WorkHandlerResult = {
  outcome: string
  counts: Record<string, number>
}

async function auditHandlerRun(
  dataSource: DataSource,
  item: ClaimedWorkItem,
  outcome: string,
  counts: Record<string, number>,
): Promise<void> {
  await appendAuditEvent(dataSource, {
    action: 'scheduled_work.run',
    actorUserId: item.requestedByUserId,
    actorOrgId: getAuthSystemAuditOrgId(),
    effectiveOrgId: item.orgId,
    resourceType: 'scheduled_work_item',
    resourceId: item.id,
    details: { kind: item.kind, outcome, ...counts },
    ipAddress: '127.0.0.1',
    requestPath: '/internal/work-queue',
    requestMethod: 'JOB',
  })
}

const COHORT_FAILURE_OUTCOMES = new Set([
  'handler_failed',
  'unknown_kind',
  'cohort_lock_lost',
  'lock_expired_before_start',
  'completion_audit_failed',
  'version_changed',
  'malformed_payload',
])

export function workOutcomeFailed(outcome: string): boolean {
  return COHORT_FAILURE_OUTCOMES.has(outcome)
}

export type ScheduledWorkContext = {
  holderId: string
  secrets: SecretsLoader
  encryptedFields: EncryptedFieldService
}

export async function runScheduledWorkHandler(
  dataSource: DataSource,
  item: ClaimedWorkItem,
  throwIfLostLease?: () => void,
  context?: ScheduledWorkContext,
): Promise<WorkHandlerResult> {
  const result = await dispatchScheduledWork(dataSource, item, throwIfLostLease, context)
  try {
    await auditHandlerRun(dataSource, item, result.outcome, result.counts)
  } catch (err) {
    console.error(`[work-queue] org=${item.orgId} kind=${item.kind} audit-failed`, err)
  }
  return result
}

async function dispatchScheduledWork(
  dataSource: DataSource,
  item: ClaimedWorkItem,
  throwIfLostLease?: () => void,
  context?: ScheduledWorkContext,
): Promise<WorkHandlerResult> {
  if (!isScheduledWorkKind(item.kind)) {
    return { outcome: 'unknown_kind', counts: {} }
  }
  switch (item.kind) {
    case 'vcp.recompute_visit_dates':
      return runVisitDateRecompute(dataSource, item, throwIfLostLease)
    case 'vcp.precompute':
      return runVcpPrecompute(dataSource, item, throwIfLostLease)
    case 'noah_es.drain_events':
      return runNoahEsEventCatchUp(dataSource, item, context)
    case 'rpt.patient_cohorts_recompute':
      return runPatientCohortRecompute(dataSource, item, throwIfLostLease)
  }
}

async function runNoahEsEventCatchUp(
  dataSource: DataSource,
  item: ClaimedWorkItem,
  context: ScheduledWorkContext | undefined,
): Promise<WorkHandlerResult> {
  if (context == null) return { outcome: 'not_configured', counts: {} }
  const { runNoahEsCatchUpForOrg } = await import('../noahEs/noahEsEventCatchUp.js')
  const result = await runNoahEsCatchUpForOrg({
    dataSource,
    orgId: item.orgId,
    holder: context.holderId,
    secrets: context.secrets,
    encryptedFields: context.encryptedFields,
  })
  return { outcome: result.outcome, counts: result.counts }
}

async function runVcpPrecompute(
  dataSource: DataSource,
  item: ClaimedWorkItem,
  throwIfLostLease?: () => void,
): Promise<WorkHandlerResult> {
  const requestedBy = item.requestedByUserId
  const result = await precomputeAllOrgs(dataSource, {
    orgIds: [item.orgId],
    recomputeVisitDates: false,
    throwIfLostLease,
    cohortRequest:
      requestedBy != null
        ? { actorUserId: requestedBy, actingAsUserId: null }
        : {
            actorUserId: null,
            actingAsUserId: null,
            systemActor: workQueuePrecomputeSystemActor(),
          },
  })
  if (result.orgIds.length === 0) {
    return { outcome: 'skipped_ineligible', counts: {} }
  }
  const row = result.results[0]
  return {
    outcome: 'completed',
    counts: {
      hoursCells: row?.hoursCells ?? 0,
      cohortMonths: row?.cohortMonths ?? 0,
      snapshotCells: row?.snapshotCells ?? 0,
      visitAnchorDatesUpdated: result.visitAnchorDatesUpdated,
    },
  }
}

async function runVisitDateRecompute(
  dataSource: DataSource,
  item: ClaimedWorkItem,
  throwIfLostLease?: () => void,
): Promise<WorkHandlerResult> {
  const payload = parseVisitDatePayload(item.payload)
  const locationIds = await resolveLocationIds(dataSource, item.orgId, payload)
  if (payload.scope === 'locations' && locationIds != null && locationIds.length === 0) {
    return { outcome: 'skipped_no_locations', counts: { locations: 0, visitRowsUpdated: 0 } }
  }
  const visitRowsUpdated = await backfillVisitAnchorDates(dataSource, {
    orgIds: [item.orgId],
    locationIds,
    force: true,
    throwIfLostLease,
  })
  await enqueueScheduledWork(dataSource, {
    orgId: item.orgId,
    kind: 'vcp.precompute',
    payload: {},
    requestedByUserId: item.requestedByUserId,
  })
  return {
    outcome: 'completed',
    counts: {
      locations: locationIds?.length ?? 0,
      visitRowsUpdated,
    },
  }
}

async function resolveLocationIds(
  dataSource: DataSource,
  orgId: number,
  payload: VisitDateRecomputePayload,
): Promise<number[] | undefined> {
  if (payload.scope === 'org') return undefined
  const slugs = [...new Set(payload.locationSlugs)]
  if (slugs.length === 0) return []
  const rows = await dataSource.getRepository(Location).find({
    where: { orgId, slug: In(slugs) },
    select: { id: true, slug: true },
  })
  return rows.map((row) => row.id)
}

async function runPatientCohortRecompute(
  dataSource: DataSource,
  item: ClaimedWorkItem,
  throwIfLostLease?: () => void,
): Promise<WorkHandlerResult> {
  const parsed = cohortRecomputePayloadSchema.safeParse(item.payload)
  if (!parsed.success) {
    return { outcome: 'malformed_payload', counts: {} }
  }
  const payload = parsed.data
  const result = await runGuardedCohortRecompute({
    dataSource,
    orgId: item.orgId,
    from: payload.from,
    to: payload.to,
    holder: payload.lockHolder,
    runSlug: payload.runSlug,
    identity: {
      actorUserId: payload.actorUserId,
      actorOrgId: payload.actorOrgId,
      effectiveOrgId: payload.effectiveOrgId,
      actingAsUserId: payload.actingAsUserId,
    },
    oldVersion: payload.oldVersion,
    newVersion: payload.newVersion,
    environment: payload.environment,
    commitSha: payload.commitSha,
    writeIntent: false,
    deferRelease: true,
    throwIfLostLease,
  })
  return {
    outcome: result.outcome,
    counts: {
      monthsVisited: result.counts.monthsVisited,
      rowsDeleted: result.counts.rowsDeleted,
      rowsInserted: result.counts.rowsInserted,
    },
  }
}

export function handlerFailureCode(): string {
  return sanitizeWorkErrorCode('handler_failed')
}
