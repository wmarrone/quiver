import type { DataSource } from 'typeorm'
import type { EncryptedFieldService } from '../crypto/EncryptedFieldService'
import type { SecretsLoader } from '../secrets/SecretsLoader'
import { In, IsNull } from 'typeorm'
import type { VisitDateRecomputePayload } from '@quiver/types'
import { Location } from '../../entities/Location'
import { Org } from '../../entities/Org'
import { DEFINITION_VERSION } from '@quiver/definitions'
import { getAuthSystemAuditOrgId, getCommitSha, getEnvName } from '../../config/env'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import { backfillVisitAnchorDates } from '../vcp/backfillVisitAnchorDates'
import { precomputeAllOrgs } from '../vcp/precomputeVcpPlanner'
import {
  systemAuditIdentity,
  workQueuePrecomputeSystemActor,
  writeCohortCompletionIfAbsent,
} from '../rpt/cohortRecomputeAudit'
import { runFromPayload } from '../rpt/cohortRecomputeRun'
import {
  isCohortRunFailure,
  isCohortRunOutcome,
  runGuardedCohortRecompute,
} from '../rpt/runGuardedCohortRecompute'
import { COHORT_RECOMPUTE_WORK_KIND, cohortRecomputePayloadSchema } from './scheduledWorkPayload'
import { enqueueVcpPrecompute, isVcpPrecomputeOrigin } from './scheduledWorkQueue'
import { recheckVcpPrecomputeRequester } from './vcpPrecomputeAccess'
import { isDirty, readRevision } from '../vcp/concessionMappingRevision'
import { rebuildConcessionHistory } from '../vcp/concessionMappingRebuild'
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

export function workOutcomeFailed(outcome: string): boolean {
  if (outcome === 'unknown_kind') return true
  if (!isCohortRunOutcome(outcome)) return false
  return isCohortRunFailure(outcome)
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
    case COHORT_RECOMPUTE_WORK_KIND:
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
  const payload = item.payload
  if (payload != null && typeof payload === 'object' && 'origin' in payload) {
    await recordRefusedPrecompute(dataSource, item, 'payload_origin')
    return { outcome: 'handler_failed', counts: {} }
  }
  if (!isVcpPrecomputeOrigin(item.origin)) {
    await recordRefusedPrecompute(dataSource, item, 'origin_refused')
    return { outcome: 'handler_failed', counts: {} }
  }
  if (item.origin === 'concession-mapping-reconcile') {
    return runConcessionMappingReconcile(dataSource, item, throwIfLostLease)
  }
  const requestedBy = item.requestedByUserId
  if (requestedBy == null) {
    await recordRefusedPrecompute(dataSource, item, 'no_requester')
    return { outcome: 'handler_failed', counts: {} }
  }
  const access = await recheckVcpPrecomputeRequester(dataSource, {
    origin: item.origin,
    userId: requestedBy,
    orgId: item.orgId,
    actingAsUserId: item.actingAsUserId,
  })
  if (!access.ok) {
    await recordRefusedPrecompute(dataSource, item, access.reason)
    return { outcome: 'handler_failed', counts: {} }
  }
  const counts: Record<string, number> = {}
  if (item.origin !== 'concession-mapping') {
    const result = await precomputeAllOrgs(dataSource, {
      orgIds: [item.orgId],
      recomputeVisitDates: false,
      throwIfLostLease,
      cohortRequest: {
        actorUserId: requestedBy,
        actingAsUserId: access.actingAsUserId,
        runSlug: item.slug,
      },
    })
    if (result.orgIds.length === 0) {
      return { outcome: 'skipped_ineligible', counts: {} }
    }
    const row = result.results[0]
    counts.hoursCells = row?.hoursCells ?? 0
    counts.cohortMonths = row?.cohortMonths ?? 0
    counts.snapshotCells = row?.snapshotCells ?? 0
    counts.visitAnchorDatesUpdated = result.visitAnchorDatesUpdated
  }
  const rebuilt = await rebuildMappedHistory(
    dataSource,
    item,
    throwIfLostLease,
    systemAuditIdentity(item.orgId, undefined, requestedBy, access.actingAsUserId),
  )
  // The dirty marker retries a missed rebuild. A miss must not fail the precompute
  // that already succeeded, or the queue retries that whole job.
  if (rebuilt === 'handler_failed' && item.origin === 'concession-mapping') {
    return { outcome: 'handler_failed', counts: {} }
  }
  return { outcome: 'completed', counts }
}

async function runConcessionMappingReconcile(
  dataSource: DataSource,
  item: ClaimedWorkItem,
  throwIfLostLease?: () => void,
): Promise<WorkHandlerResult> {
  if (item.requestedByUserId != null || item.actingAsUserId != null) {
    await recordRefusedPrecompute(dataSource, item, 'reconcile_has_requester')
    return { outcome: 'handler_failed', counts: {} }
  }
  const payload = item.payload
  if (payload != null && typeof payload === 'object' && Object.keys(payload).length > 0) {
    await recordRefusedPrecompute(dataSource, item, 'payload_keys')
    return { outcome: 'handler_failed', counts: {} }
  }
  const org = await dataSource.getRepository(Org).findOne({
    where: { id: item.orgId, deactivatedAt: IsNull() },
  })
  if (org == null) return { outcome: 'skipped_ineligible', counts: {} }
  const rebuilt = await rebuildMappedHistory(
    dataSource,
    item,
    throwIfLostLease,
    systemAuditIdentity(item.orgId, `concession-mapping-reconciler:${getEnvName()}`, null, null),
  )
  return { outcome: rebuilt, counts: {} }
}

/**
 * A finished rewrite logs as completed. An incomplete rewrite or a lost fence
 * logs as failed so the marker stays dirty and the queue retries. A lock held
 * by another runner is not a failure of this pass.
 */
async function rebuildMappedHistory(
  dataSource: DataSource,
  item: ClaimedWorkItem,
  throwIfLostLease: (() => void) | undefined,
  identity: {
    actorUserId: number | null
    actorOrgId: number
    effectiveOrgId: number
    actingAsUserId: number | null
    systemActor?: string
  },
): Promise<'completed' | 'handler_failed'> {
  const revision = await readRevision(dataSource, item.orgId)
  if (!isDirty(revision)) return 'completed'
  const rebuilt = await rebuildConcessionHistory({
    dataSource,
    orgId: item.orgId,
    receiptSlug: item.slug,
    throwIfLostLease,
    identity,
  })
  if (!rebuilt.rewrote && rebuilt.reason !== 'lock_held') return 'handler_failed'
  return 'completed'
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
  if (item.origin === 'timezone-save' || item.origin === 'operator-follow-on') {
    await enqueueVcpPrecompute(dataSource, {
      orgId: item.orgId,
      origin: item.origin,
      requestedByUserId: item.requestedByUserId,
      actingAsUserId: item.actingAsUserId,
    })
  }
  return {
    outcome: 'completed',
    counts: {
      locations: locationIds?.length ?? 0,
      visitRowsUpdated,
    },
  }
}

async function recordRefusedPrecompute(
  dataSource: DataSource,
  item: ClaimedWorkItem,
  reason: string,
): Promise<void> {
  const month = new Date().toISOString().slice(0, 7)
  await writeCohortCompletionIfAbsent(
    dataSource,
    item.orgId,
    systemAuditIdentity(
      item.orgId,
      item.requestedByUserId == null ? workQueuePrecomputeSystemActor() : undefined,
      item.requestedByUserId,
      item.actingAsUserId,
    ),
    {
      runSlug: item.slug,
      from: month,
      to: month,
      orgId: item.orgId,
      oldVersion: DEFINITION_VERSION,
      newVersion: DEFINITION_VERSION,
      environment: getEnvName(),
      commitSha: getCommitSha(),
      outcome: 'failed',
      reason,
      monthsVisited: 0,
      rowsDeleted: 0,
      rowsInserted: 0,
      start: 'manual',
    },
  )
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
  const run = runFromPayload(parsed.data, item.orgId)
  const result = await runGuardedCohortRecompute({
    dataSource,
    orgId: item.orgId,
    from: run.details.from,
    to: run.details.to,
    holder: run.holder,
    runSlug: run.details.runSlug,
    identity: run.identity,
    oldVersion: run.details.oldVersion,
    newVersion: run.details.newVersion,
    environment: run.details.environment,
    commitSha: run.details.commitSha,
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
