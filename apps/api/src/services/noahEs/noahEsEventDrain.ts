import {
  CDR_IMPORT_MECHANISM_BY_KEY,
  requireNoahEsEhrSystem,
  type NoahEsKnownActivityFailure,
  type NoahEsOperatorStatus,
} from '@quiver/types'
import { In, type DataSource } from 'typeorm'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { NoahEsConnection } from '../../entities/NoahEsConnection'
import { NoahEsEvent } from '../../entities/NoahEsEvent'
import { Org } from '../../entities/Org'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import {
  isAcceptingNewIngest,
  registerInFlightIngest,
  unregisterInFlightIngest,
} from '../cdr/ingestRunRegistry'
import {
  ATTENDED_LEASE_RENEW_MS,
  acquireOrgIngestLease,
  LostOrgIngestLeaseError,
  releaseOrgIngestLease,
  renewOrgIngestLease,
} from '../cdr/orgIngestLease'
import type { NoahEsEventFetchResult } from './NoahEsApiClient'
import type { NoahEsHarvestService } from './NoahEsHarvestService'
import { NOAH_ES_AUDIOGRAM_DATA_FMT, NOAH_ES_AUDIOGRAM_DATA_TYPE_CODE } from './noahEsHarvestHttp'
import { readNoahEsActionDataType } from './noahEsActionLocator'
import { writeNoahEsAction } from './noahEsActionWrite'
import type { NoahEsAuditFn } from './noahEsConnectionService'
import {
  NOAH_ES_EVENT_ATTEMPT_CAP,
  NOAH_ES_EVENT_DRAIN_MAX_BATCHES,
  NOAH_ES_EVENT_DRAIN_SOURCE_REF,
  NOAH_ES_EVENT_HEARTBEAT_STALE_MS,
  NOAH_ES_EVENT_LEASE_MS,
  NOAH_ES_RETRY_AFTER_CAP_MS,
  noahEsEventHandlerKind,
} from './noahEsEventConstants'
import { handleNoahEsActionDeleted } from './noahEsActionDeleted'
import { handleNoahEsFieldRequirements } from './noahEsFieldRequirements'
import { handleNoahEsPatientDeleted } from './noahEsPatientDeleted'
import { handleNoahEsPatientMerged } from './noahEsPatientMerged'
import {
  noahEsActionFetchUrl,
  noahEsActionSessionFromHref,
  noahEsAllowlistedEventHref,
  noahEsPatientChartUrlFromActionHref,
} from './noahEsEventHref'
import {
  backOffNoahEsForbiddenBreaker,
  emptyNoahEsBreakerTally,
  noahEsForbiddenBreakerTripped,
  noteNoahEsEventFetch,
  type NoahEsBreakerTally,
} from './noahEsForbiddenBreaker'
import {
  loadNoahEsEventPatients,
  resolveNoahEsActionPatient,
  type NoahEsActionPatientResult,
} from './noahEsEventPatientLookup'
import { noahEsActionWriteAudit } from './noahEsPatientAudit'
import {
  NOAH_ES_EVENT_AUDIT_FAILED_PHRASE,
  appendNoahEsAuditFailOpen,
} from './noahEsAuditFailureLog'
import { emptyNoahEsHarvestCounts } from './noahEsHarvestLoop'
import { readNoahEsChartDemographics } from './noahEsPatientDemographics'
import { readNoahEsPatientGuid } from './noahEsPatientRead'

/** Write methods are `never`, so the full HIMSA client cannot be passed here. */
export type NoahEsEventReadClient = {
  fetchEventResource(url: string): Promise<NoahEsEventFetchResult>
} & {
  appConnectionRequest?: never
  upsertEventSubscription?: never
  deleteEventSubscription?: never
  listPatients?: never
  openPatient?: never
  searchPatientPage?: never
  getAction?: never
  getCurrentDataAccess?: never
}

const CONNECTED_STATUSES = new Set<NoahEsOperatorStatus>(['connected_full', 'connected_partial'])

export type NoahEsEventGrantSnapshot = {
  connected: boolean
  operatorStatus?: NoahEsOperatorStatus
  grantedDataTypeCodes?: readonly number[]
}

export type NoahEsEventGrantPort = {
  readGrantForHarvest(
    orgSlug: string,
    trigger?: string,
  ): Promise<NoahEsEventGrantSnapshot | unknown>
  readSavedGrant(orgSlug: string): Promise<NoahEsEventGrantSnapshot>
} & {
  refresh?: never
}

/**
 * Audit callback for system-initiated grant refreshes (`actorUserId: null` with trigger recorded).
 */
export function createNoahEsSystemGrantAudit(
  dataSource: DataSource,
  defaultTrigger: string,
): NoahEsAuditFn {
  return async (event) => {
    try {
      await appendAuditEvent(dataSource, {
        action: event.action,
        actorUserId: null,
        actorOrgId: event.actorOrgId,
        effectiveOrgId: event.actorOrgId,
        resourceType: event.resourceType,
        resourceId: event.resourceId,
        details: {
          requestSlug: event.requestSlug,
          outcome: event.outcome,
          trigger: event.trigger ?? defaultTrigger,
        },
        ipAddress: '127.0.0.1',
        requestPath: '/internal/noah-es-event-drain',
        requestMethod: 'POST',
      })
    } catch (err) {
      console.error('NOAH ES grant refresh audit failed', err instanceof Error ? err.name : 'error')
    }
  }
}

export type NoahEsEventHarvestPort = Pick<
  NoahEsHarvestService,
  'persistPatient' | 'runCollapse'
> & {
  persistAction?: never
  start?: never
}

export type NoahEsEventPassSettings = {
  claimBatch: number
  collapseThreshold: number
  eventCap: number
  collapseCap: number
}

type Owner = { holder: string; runId: string }

/**
 * One practice. Patient matching uses loadNoahEsEventPatients and resolveForEs.
 * The client type exposes only the event GET.
 */
export async function runNoahEsEventPass(deps: {
  dataSource: DataSource
  holder: string
  connectionSlug: string
  settings: NoahEsEventPassSettings
  api: NoahEsEventReadClient
  harvest: NoahEsEventHarvestPort
  connections: NoahEsEventGrantPort
  now?: () => Date
}): Promise<{ outcome: string; counts: Record<string, number> }> {
  if (!isAcceptingNewIngest()) return { outcome: 'shutting_down', counts: {} }
  const now = deps.now ?? (() => new Date())
  const connection = await deps.dataSource.getRepository(NoahEsConnection).findOne({
    where: { slug: deps.connectionSlug },
  })
  if (connection == null || connection.tenantId == null || connection.apiBaseUrl == null) {
    return { outcome: 'not_connected', counts: {} }
  }
  if (!CONNECTED_STATUSES.has(connection.operatorStatus)) {
    await ignorePendingEventsForDisconnected(deps.dataSource, connection.id, now())
    return { outcome: 'not_connected', counts: {} }
  }
  const org = await deps.dataSource.getRepository(Org).findOne({ where: { id: connection.orgId } })
  if (org == null) return { outcome: 'not_connected', counts: {} }

  const pending = await countPending(deps.dataSource, connection.id, now())
  if (pending >= deps.settings.collapseThreshold) {
    const collapsed = await collapsePractice(deps, org, connection.id)
    return { outcome: collapsed ? 'collapsed' : 'collapse_deferred', counts: { pending } }
  }

  const acquired = await acquireOrgIngestLease(deps.dataSource, {
    orgId: org.id,
    holder: deps.holder,
    class: 'event',
    countTowardCap: false,
    caps: { maxConcurrent: 1, maxConcurrentHeavy: 1 },
    eventCap: deps.settings.eventCap,
    leaseMs: NOAH_ES_EVENT_LEASE_MS,
    now: now(),
  })
  if (!acquired.ok) return { outcome: acquired.reason, counts: { pending } }

  const run = await openEventRun(deps.dataSource, org.id)
  registerInFlightIngest({
    runId: run.id,
    orgId: org.id,
    sourceRef: NOAH_ES_EVENT_DRAIN_SOURCE_REF,
  })
  const owner: Owner = { holder: deps.holder, runId: run.id }
  const counts: Record<string, number> = {}
  const tally: { current: NoahEsBreakerTally } = { current: emptyNoahEsBreakerTally() }
  const forbiddenGrantState: ForbiddenGrantState = { checked: false, snapshot: null }
  let outcome: 'succeeded' | 'partial' | 'interrupted' | 'failed' | 'forbidden_breaker' =
    'succeeded'
  const renewTimer = setInterval(() => {
    void renewOwned(deps, org.id, owner, now()).catch((err: unknown) => {
      console.error('NOAH ES event lease renew failed', err instanceof Error ? err.name : 'error')
    })
  }, ATTENDED_LEASE_RENEW_MS)
  renewTimer.unref?.()
  try {
    for (let batch = 0; batch < NOAH_ES_EVENT_DRAIN_MAX_BATCHES; batch += 1) {
      if (!isAcceptingNewIngest()) {
        await returnOwnedToPending(deps.dataSource, connection.id, owner, true)
        outcome = 'interrupted'
        break
      }
      const due = await countPending(deps.dataSource, connection.id, now())
      if (due >= deps.settings.collapseThreshold) {
        clearInterval(renewTimer)
        await releaseOrgIngestLease(deps.dataSource, org.id, deps.holder)
        const collapsed = await collapsePractice(deps, org, connection.id)
        outcome = collapsed ? 'succeeded' : 'interrupted'
        break
      }
      const claimed = await claimBatch(
        deps.dataSource,
        connection.id,
        deps.settings.claimBatch,
        now(),
        owner,
      )
      if (claimed.length === 0) break
      await renewOwned(deps, org.id, owner, now())
      const stop = await handleBatch(deps, {
        org,
        connection,
        run,
        owner,
        events: claimed,
        counts,
        tally,
        forbiddenGrantState,
      })
      if (stop === 'not_connected') {
        await ignoreOwnedAndPendingForDisconnected(deps.dataSource, connection.id, owner, now())
        outcome = 'succeeded'
        break
      }
      if (stop === 'forbidden_breaker') {
        outcome = 'forbidden_breaker'
        break
      }
      if (stop === 'token_rejected') {
        await returnOwnedToPending(deps.dataSource, connection.id, owner, false)
        outcome = 'partial'
        break
      }
      if (stop === 'interrupted') {
        await returnOwnedToPending(deps.dataSource, connection.id, owner, false)
        outcome = 'interrupted'
        break
      }
    }
    // cdr_ingestion_run.status is varchar(16). The pass outcome stays forbidden_breaker.
    run.status = outcome === 'forbidden_breaker' ? 'forbidden' : outcome
    run.finishedAt = now()
    run.errorsSummary = counts
    await deps.dataSource.getRepository(CdrIngestionRun).save(run)
    return { outcome, counts }
  } catch (err) {
    if (err instanceof LostOrgIngestLeaseError) {
      await returnOwnedToPending(deps.dataSource, connection.id, owner, false)
      run.status = 'interrupted'
      run.finishedAt = now()
      run.errorsSummary = counts
      await deps.dataSource.getRepository(CdrIngestionRun).save(run)
      return { outcome: 'interrupted', counts }
    }
    console.error('NOAH ES event drain failed', err instanceof Error ? err.name : 'error')
    await returnOwnedToPending(deps.dataSource, connection.id, owner, true)
    run.status = 'failed'
    run.finishedAt = now()
    await deps.dataSource.getRepository(CdrIngestionRun).save(run)
    return { outcome: 'failed', counts }
  } finally {
    clearInterval(renewTimer)
    unregisterInFlightIngest(run.id)
    await releaseOrgIngestLease(deps.dataSource, org.id, deps.holder)
  }
}

async function renewOwned(
  deps: { dataSource: DataSource },
  orgId: number,
  owner: Owner,
  now: Date,
): Promise<void> {
  await renewOrgIngestLease(deps.dataSource, orgId, owner.holder, {
    now,
    leaseMs: NOAH_ES_EVENT_LEASE_MS,
  })
  await deps.dataSource.query(
    `UPDATE noah_es_event
      SET heartbeat_at = ?
      WHERE status = 'running' AND claimed_by = ? AND run_id = ?`,
    [now, owner.holder, owner.runId],
  )
  await deps.dataSource
    .getRepository(CdrIngestionRun)
    .update({ id: owner.runId }, { updatedAt: now })
}

type ForbiddenGrantState = {
  checked: boolean
  snapshot: NoahEsEventGrantSnapshot | null
}

async function handleBatch(
  deps: {
    dataSource: DataSource
    api: NoahEsEventReadClient
    harvest: NoahEsEventHarvestPort
    connections: NoahEsEventGrantPort
    now?: () => Date
  },
  input: {
    org: Org
    connection: NoahEsConnection
    run: CdrIngestionRun
    owner: Owner
    events: NoahEsEvent[]
    counts: Record<string, number>
    tally: { current: NoahEsBreakerTally }
    forbiddenGrantState: ForbiddenGrantState
  },
): Promise<'continue' | 'token_rejected' | 'interrupted' | 'forbidden_breaker' | 'not_connected'> {
  const now = deps.now?.() ?? new Date()
  const ready: Array<{ event: NoahEsEvent; fetchUrl: string; kind: 'patient' | 'action' }> = []
  for (const event of input.events) {
    if (!isAcceptingNewIngest()) return 'interrupted'
    const kind = noahEsEventHandlerKind(event.eventType)
    if (kind === 'ignored') {
      await finishOwned(deps.dataSource, event, input.owner, 'ignored', 'ignored', null, now)
      bump(input.counts, 'ignored')
      continue
    }
    if (event.tenantId == null || input.connection.tenantId == null) {
      await finishOwnedFailed(
        deps.dataSource,
        event,
        input.owner,
        'tenant_mismatch',
        'tenant_mismatch',
        now,
      )
      bump(input.counts, 'failed')
      continue
    }
    if (event.tenantId.toLowerCase() !== input.connection.tenantId.toLowerCase()) {
      await finishOwnedFailed(
        deps.dataSource,
        event,
        input.owner,
        'tenant_mismatch',
        'tenant_mismatch',
        now,
      )
      bump(input.counts, 'failed')
      continue
    }
    if (
      kind === 'patient_deleted' ||
      kind === 'patient_merged' ||
      kind === 'action_deleted' ||
      kind === 'field_requirements'
    ) {
      const outcome =
        kind === 'field_requirements'
          ? handleNoahEsFieldRequirements(event.id)
          : kind === 'patient_deleted'
            ? await handleNoahEsPatientDeleted(deps.dataSource, {
                orgId: input.org.id,
                connectionId: input.connection.id,
                event,
              })
            : kind === 'patient_merged'
              ? await handleNoahEsPatientMerged(deps.dataSource, {
                  orgId: input.org.id,
                  connectionId: input.connection.id,
                  event,
                })
              : await handleNoahEsActionDeleted(deps.dataSource, {
                  orgId: input.org.id,
                  connectionId: input.connection.id,
                  event,
                })
      if (outcome === 'merge_parties_missing') {
        await finishOwnedFailed(
          deps.dataSource,
          event,
          input.owner,
          'merge_parties_missing',
          null,
          now,
        )
        bump(input.counts, 'failed')
      } else if (outcome === 'field_requirements_logged') {
        await finishOwned(deps.dataSource, event, input.owner, 'ignored', outcome, null, now)
        bump(input.counts, 'succeeded')
      } else {
        await finishOwned(deps.dataSource, event, input.owner, 'succeeded', outcome, null, now)
        bump(input.counts, 'succeeded')
      }
      continue
    }
    if (kind !== 'patient' && kind !== 'action' && kind !== 'permissions') {
      await finishOwned(deps.dataSource, event, input.owner, 'ignored', 'ignored', null, now)
      bump(input.counts, 'ignored')
      continue
    }
    if (await echoMatches(deps.dataSource, input.connection.id, event, now)) {
      await finishOwned(deps.dataSource, event, input.owner, 'ignored', 'self_echo', null, now)
      bump(input.counts, 'ignored')
      continue
    }
    if (kind === 'permissions') {
      try {
        const refreshed = await deps.connections.readGrantForHarvest(
          input.org.slug,
          'permissions_notice',
        )
        await audit(
          deps.dataSource,
          input.connection.id,
          input.org.id,
          'noah_es.event.grant_refresh',
          'grant_refresh',
          event.id,
        )
        await finishOwned(
          deps.dataSource,
          event,
          input.owner,
          'succeeded',
          'grant_refresh',
          null,
          now,
        )
        bump(input.counts, 'succeeded')
        input.forbiddenGrantState.checked = false
        input.forbiddenGrantState.snapshot = null
        const afterGrant =
          extractGrantSnapshot(refreshed) ?? (await deps.connections.readSavedGrant(input.org.slug))
        if (!afterGrant.connected) {
          return 'not_connected'
        }
      } catch {
        bump(
          input.counts,
          await retryOwned(deps.dataSource, event, input.owner, 'grant_refresh_failed', null, now),
        )
      }
      continue
    }
    if (
      event.href == null ||
      input.connection.apiBaseUrl == null ||
      input.connection.tenantId == null
    ) {
      await finishOwnedFailed(
        deps.dataSource,
        event,
        input.owner,
        'href_rejected',
        'href_rejected',
        now,
      )
      bump(input.counts, 'failed')
      continue
    }
    const allowed = noahEsAllowlistedEventHref(
      event.href,
      input.connection.apiBaseUrl,
      input.connection.tenantId,
    )
    if (allowed == null) {
      await finishOwnedFailed(
        deps.dataSource,
        event,
        input.owner,
        'href_rejected',
        'href_rejected',
        now,
      )
      bump(input.counts, 'failed')
      continue
    }
    if (kind === 'action' && noahEsActionSessionFromHref(event.href) == null) {
      await finishOwnedFailed(
        deps.dataSource,
        event,
        input.owner,
        'session_missing',
        'session_missing',
        now,
      )
      bump(input.counts, 'failed')
      continue
    }
    const fetchUrl =
      kind === 'action' ? noahEsActionFetchUrl(allowed.toString()) : allowed.toString()
    if (fetchUrl == null) {
      await finishOwnedFailed(
        deps.dataSource,
        event,
        input.owner,
        'href_rejected',
        'href_rejected',
        now,
      )
      bump(input.counts, 'failed')
      continue
    }
    ready.push({ event, fetchUrl, kind })
  }

  const groups = new Map<string, typeof ready>()
  for (const row of ready) {
    const list = groups.get(row.fetchUrl) ?? []
    list.push(row)
    groups.set(row.fetchUrl, list)
  }
  for (const [fetchUrl, group] of groups) {
    if (!isAcceptingNewIngest()) return 'interrupted'
    const currentGrant = await deps.connections.readSavedGrant(input.org.slug)
    if (!currentGrant.connected) return 'not_connected'
    await renewOwned(deps, input.org.id, input.owner, now)
    let fetched = await deps.api.fetchEventResource(fetchUrl)
    await renewOwned(deps, input.org.id, input.owner, deps.now?.() ?? new Date())
    if (fetched.kind === 'token_rejected') return 'token_rejected'
    if (
      group[0]?.kind === 'action' &&
      fetched.kind === 'ok' &&
      audiogramActionNeedsFormat502(fetched.body)
    ) {
      const url502 = noahEsActionFetchUrl(fetchUrl, NOAH_ES_AUDIOGRAM_DATA_FMT)
      if (url502 != null) {
        const upgraded = await deps.api.fetchEventResource(url502)
        await renewOwned(deps, input.org.id, input.owner, deps.now?.() ?? new Date())
        if (upgraded.kind === 'token_rejected') return 'token_rejected'
        if (upgraded.kind === 'ok') fetched = upgraded
      }
    }
    for (const row of group) {
      const code = await applyFetch(deps, input, row, fetched)
      if (code === 'token_rejected') return 'token_rejected'
      if (code === 'not_connected') {
        bump(input.counts, 'ignored')
        return 'not_connected'
      }
      bump(input.counts, code === 'forbidden' ? 'failed' : code)
      if (code === 'ignored') continue
      input.tally.current = noteNoahEsEventFetch(
        input.tally.current,
        code === 'forbidden' ? 'forbidden' : 'other',
      )
      if (noahEsForbiddenBreakerTripped(input.tally.current)) {
        await backOffNoahEsForbiddenBreaker(deps.dataSource, {
          connectionId: input.connection.id,
          claimedBy: input.owner.holder,
          runId: input.owner.runId,
          now: deps.now?.() ?? new Date(),
          tally: input.tally.current,
        })
        return 'forbidden_breaker'
      }
    }
  }
  return 'continue'
}

async function applyFetch(
  deps: {
    dataSource: DataSource
    api: NoahEsEventReadClient
    harvest: NoahEsEventHarvestPort
    connections: NoahEsEventGrantPort
    now?: () => Date
  },
  input: {
    org: Org
    connection: NoahEsConnection
    run: CdrIngestionRun
    owner: Owner
    forbiddenGrantState: ForbiddenGrantState
  },
  row: { event: NoahEsEvent; kind: 'patient' | 'action' },
  fetched: NoahEsEventFetchResult,
): Promise<string> {
  const now = deps.now?.() ?? new Date()
  if (fetched.kind === 'forbidden') {
    return handleForbiddenFetch(deps, input, row, now)
  }
  if (fetched.kind === 'retryable') {
    return retryOwned(
      deps.dataSource,
      row.event,
      input.owner,
      'retryable',
      fetched.retryAfterMs,
      now,
    )
  }
  if (fetched.kind === 'rejected' || fetched.kind === 'token_rejected') {
    await finishOwnedFailed(
      deps.dataSource,
      row.event,
      input.owner,
      'fetch_rejected',
      'fetch_rejected',
      now,
    )
    return 'failed'
  }
  await audit(
    deps.dataSource,
    input.connection.id,
    input.org.id,
    'noah_es.event.fetch',
    row.kind,
    row.event.id,
  )
  if (row.kind === 'patient') {
    const outcome = await projectPatient(deps, input.org, input.run, fetched.body)
    if (outcome === 'failed') {
      return retryOwned(deps.dataSource, row.event, input.owner, 'project_failed', null, now)
    }
    if (outcome === 'guid_reuse') {
      await finishOwned(deps.dataSource, row.event, input.owner, 'succeeded', outcome, null, now)
      return 'succeeded'
    }
    if (outcome === 'guid_missing' || outcome === 'chart_refused') {
      await finishOwnedFailed(deps.dataSource, row.event, input.owner, outcome, outcome, now)
      return 'failed'
    }
    if (outcome === 'ambiguous') {
      await finishOwnedFailed(
        deps.dataSource,
        row.event,
        input.owner,
        'ambiguous',
        'ambiguous',
        now,
      )
      return 'ambiguous'
    }
    await finishOwned(deps.dataSource, row.event, input.owner, 'succeeded', outcome, null, now)
    return outcome
  }
  const savedGrant = await deps.connections.readSavedGrant(input.org.slug)
  if (!savedGrant.connected) {
    await finishOwned(
      deps.dataSource,
      row.event,
      input.owner,
      'ignored',
      'practice_not_connected',
      null,
      now,
    )
    return 'not_connected'
  }
  const actionDataType = readNoahEsActionDataType(fetched.body)
  const grantedCodes = savedGrant.grantedDataTypeCodes ?? []
  if (actionDataType == null || !grantedCodes.includes(actionDataType)) {
    await finishOwned(deps.dataSource, row.event, input.owner, 'ignored', 'not_granted', null, now)
    return 'ignored'
  }
  const session = noahEsActionSessionFromHref(row.event.href ?? '')
  const resolved = await findPatient(deps.dataSource, input.org.id, session?.patientId ?? null)
  if (resolved.status === 'patient_retired') {
    return finishPatientRetired(deps.dataSource, row.event, input.owner, now)
  }
  let patient = resolved.status === 'patient' ? resolved.patient : null
  if (patient == null) {
    const chartUrl = noahEsPatientChartUrlFromActionHref(
      row.event.href ?? '',
      input.connection.tenantId ?? '',
    )
    const allowedChart =
      chartUrl == null || input.connection.apiBaseUrl == null || input.connection.tenantId == null
        ? null
        : noahEsAllowlistedEventHref(
            chartUrl,
            input.connection.apiBaseUrl,
            input.connection.tenantId,
          )
    if (allowedChart == null) {
      await finishOwnedFailed(
        deps.dataSource,
        row.event,
        input.owner,
        'patient_missing',
        'patient_missing',
        now,
      )
      return 'failed'
    }
    const chart = await deps.api.fetchEventResource(allowedChart.toString())
    if (chart.kind === 'token_rejected') return 'token_rejected'
    if (chart.kind === 'retryable') {
      return retryOwned(
        deps.dataSource,
        row.event,
        input.owner,
        'retryable',
        chart.retryAfterMs,
        now,
      )
    }
    if (chart.kind === 'forbidden') {
      return handleForbiddenFetch(deps, input, row, now)
    }
    if (chart.kind !== 'ok') {
      await finishOwnedFailed(
        deps.dataSource,
        row.event,
        input.owner,
        'patient_missing',
        'patient_missing',
        now,
      )
      return 'failed'
    }
    await audit(
      deps.dataSource,
      input.connection.id,
      input.org.id,
      'noah_es.event.fetch',
      'patient',
      row.event.id,
    )
    const projected = await projectPatient(deps, input.org, input.run, chart.body)
    if (projected === 'failed') {
      return retryOwned(deps.dataSource, row.event, input.owner, 'project_failed', null, now)
    }
    if (
      projected === 'guid_missing' ||
      projected === 'ambiguous' ||
      projected === 'chart_refused'
    ) {
      await finishOwnedFailed(deps.dataSource, row.event, input.owner, projected, projected, now)
      return 'failed'
    }
    const guid = readNoahEsPatientGuid(chart.body)
    const again = await findPatient(deps.dataSource, input.org.id, guid)
    if (again.status === 'patient_retired') {
      return finishPatientRetired(deps.dataSource, row.event, input.owner, now)
    }
    patient = again.status === 'patient' ? again.patient : null
    if (projected === 'guid_reuse' && patient == null) {
      await finishOwned(
        deps.dataSource,
        row.event,
        input.owner,
        'succeeded',
        'guid_reuse',
        null,
        now,
      )
      return 'succeeded'
    }
  }
  if (patient == null) {
    await finishOwnedFailed(
      deps.dataSource,
      row.event,
      input.owner,
      'patient_missing',
      'patient_missing',
      now,
    )
    return 'failed'
  }
  const written = await writeNoahEsAction({
    dataSource: deps.dataSource,
    org: input.org,
    run: input.run,
    patient,
    actionId: session?.actionId ?? row.event.resourceId ?? '',
    body: fetched.body,
    counts: emptyNoahEsHarvestCounts(),
    sessionId: session?.sessionId ?? null,
    moveKbMeasure: false,
  })
  if (written === 'failed') {
    return retryOwned(deps.dataSource, row.event, input.owner, 'project_failed', null, now)
  }
  await appendNoahEsAuditFailOpen(deps.dataSource, {
    phrase: NOAH_ES_EVENT_AUDIT_FAILED_PHRASE,
    event: noahEsActionWriteAudit({
      orgId: input.org.id,
      patientId: patient.id,
      eventId: row.event.id,
    }),
    outcome: written,
    noahEsEventId: row.event.id,
  })
  await finishOwned(deps.dataSource, row.event, input.owner, 'succeeded', written, null, now)
  return written
}

function extractGrantSnapshot(value: unknown): NoahEsEventGrantSnapshot | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (typeof record.connected !== 'boolean') return null
  const status =
    typeof record.operatorStatus === 'string'
      ? (record.operatorStatus as NoahEsOperatorStatus)
      : undefined
  const granted = Array.isArray(record.grantedDataTypeCodes)
    ? record.grantedDataTypeCodes.filter((code): code is number => typeof code === 'number')
    : undefined
  return {
    connected: record.connected,
    ...(status != null ? { operatorStatus: status } : {}),
    ...(granted != null ? { grantedDataTypeCodes: granted } : {}),
  }
}

async function handleForbiddenFetch(
  deps: {
    dataSource: DataSource
    connections: NoahEsEventGrantPort
  },
  input: {
    org: Org
    owner: Owner
    forbiddenGrantState: ForbiddenGrantState
  },
  row: { event: NoahEsEvent; kind: 'patient' | 'action' },
  now: Date,
): Promise<'not_connected' | 'ignored' | 'forbidden'> {
  if (!input.forbiddenGrantState.checked) {
    input.forbiddenGrantState.checked = true
    try {
      const refreshed = await deps.connections.readGrantForHarvest(
        input.org.slug,
        'event_drain_forbidden',
      )
      input.forbiddenGrantState.snapshot =
        extractGrantSnapshot(refreshed) ?? (await deps.connections.readSavedGrant(input.org.slug))
    } catch {
      // Transport or credentials failure: fail closed and keep saved status unchanged.
      input.forbiddenGrantState.snapshot = null
    }
  }
  const snap = input.forbiddenGrantState.snapshot
  if (snap != null && !snap.connected) {
    await finishOwned(
      deps.dataSource,
      row.event,
      input.owner,
      'ignored',
      'practice_not_connected',
      null,
      now,
    )
    return 'not_connected'
  }
  if (snap != null && snap.operatorStatus === 'connected_partial') {
    await finishOwned(deps.dataSource, row.event, input.owner, 'ignored', 'not_granted', null, now)
    return 'ignored'
  }
  await finishOwnedFailed(deps.dataSource, row.event, input.owner, 'forbidden', 'forbidden', now)
  return 'forbidden'
}

async function ignorePendingEventsForDisconnected(
  dataSource: DataSource,
  connectionId: number,
  now: Date,
): Promise<void> {
  await dataSource.query(
    `UPDATE noah_es_event
      SET status = 'ignored',
          outcome = 'practice_not_connected',
          last_error = NULL,
          finished_at = ?,
          heartbeat_at = ?,
          claimed_by = NULL,
          run_id = NULL
      WHERE connection_id = ?
        AND (
          status = 'pending'
          OR (status = 'running' AND claimed_by IS NOT NULL AND run_id IS NOT NULL)
        )`,
    [now, now, connectionId],
  )
}

async function ignoreOwnedAndPendingForDisconnected(
  dataSource: DataSource,
  connectionId: number,
  owner: Owner,
  now: Date,
): Promise<void> {
  await dataSource.query(
    `UPDATE noah_es_event
      SET status = 'ignored',
          outcome = 'practice_not_connected',
          last_error = NULL,
          finished_at = ?,
          heartbeat_at = ?,
          claimed_by = NULL,
          run_id = NULL
      WHERE connection_id = ?
        AND (
          status = 'pending'
          OR (status = 'running' AND claimed_by = ? AND run_id = ?)
        )`,
    [now, now, connectionId, owner.holder, owner.runId],
  )
}

function bump(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1
}

async function projectPatient(
  deps: { dataSource: DataSource; harvest: NoahEsEventHarvestPort },
  org: Org,
  run: CdrIngestionRun,
  chart: unknown,
): Promise<string> {
  const guid = readNoahEsPatientGuid(chart)
  if (guid == null) return 'guid_missing'
  const demographics = readNoahEsChartDemographics(chart)
  const resolver = await loadNoahEsEventPatients(deps.dataSource.manager, org.id, {
    guid,
    dateOfBirth: demographics.patch.dateOfBirth ?? null,
    familyName: demographics.patch.familyName ?? null,
  })
  const handling = await deps.harvest.persistPatient({
    org,
    run,
    resolver,
    noahEs: requireNoahEsEhrSystem().code,
    chart,
    counts: emptyNoahEsHarvestCounts(),
    patients: new Map(),
  })
  if (handling.kind === 'ambiguous') return 'ambiguous'
  if (handling.kind === 'guid_reuse') return 'guid_reuse'
  if (handling.kind === 'refused') return 'chart_refused'
  if (handling.kind === 'failed') return 'failed'
  return handling.match
}

async function echoMatches(
  dataSource: DataSource,
  connectionId: number,
  event: NoahEsEvent,
  now: Date,
): Promise<boolean> {
  if (event.correlationId != null) {
    const rows = (await dataSource.query(
      `SELECT id FROM noah_es_write_echo
        WHERE connection_id = ? AND expires_at > ? AND correlation_id = ? LIMIT 1`,
      [connectionId, now, event.correlationId],
    )) as unknown[]
    return rows.length > 0
  }
  const patientResource = echoPatientResource(event)
  if (patientResource == null) return false
  const rows = (await dataSource.query(
    `SELECT id FROM noah_es_write_echo
      WHERE connection_id = ? AND expires_at > ? AND patient_resource_id = ? LIMIT 1`,
    [connectionId, now, patientResource],
  )) as unknown[]
  return rows.length > 0
}

/** Action notices store the action id in resource_id. The echo key is the patient. */
function echoPatientResource(event: NoahEsEvent): string | null {
  if (noahEsEventHandlerKind(event.eventType) === 'action') {
    return noahEsActionSessionFromHref(event.href ?? '')?.patientId ?? null
  }
  return event.resourceId
}

async function findPatient(
  dataSource: DataSource,
  orgId: number,
  guid: string | null,
): Promise<NoahEsActionPatientResult> {
  return resolveNoahEsActionPatient(dataSource, orgId, guid)
}

async function finishPatientRetired(
  dataSource: DataSource,
  event: NoahEsEvent,
  owner: Owner,
  now: Date,
): Promise<'failed'> {
  await finishOwnedFailed(dataSource, event, owner, 'patient_retired', 'patient_retired', now)
  return 'failed'
}

async function retryOwned(
  dataSource: DataSource,
  event: NoahEsEvent,
  owner: Owner,
  code: string,
  retryAfterMs: number | null,
  now: Date,
): Promise<string> {
  const attempt = event.attempt + 1
  if (attempt >= NOAH_ES_EVENT_ATTEMPT_CAP) {
    await finishOwnedFailed(dataSource, event, owner, 'attempt_cap', 'attempt_cap', now)
    return 'failed'
  }
  const delay = Math.min(retryAfterMs ?? 1_000, NOAH_ES_RETRY_AFTER_CAP_MS)
  await dataSource.query(
    `UPDATE noah_es_event
      SET status = 'pending', attempt = ?, available_at = ?, last_error = ?,
          heartbeat_at = NULL, claimed_by = NULL, run_id = NULL
      WHERE id = ? AND status = 'running' AND claimed_by = ? AND run_id = ?`,
    [attempt, new Date(now.getTime() + delay), code, event.id, owner.holder, owner.runId],
  )
  return 'retryable'
}

async function finishOwnedFailed(
  dataSource: DataSource,
  event: NoahEsEvent,
  owner: Owner,
  outcome: NoahEsKnownActivityFailure,
  lastError: string | null,
  now: Date,
): Promise<void> {
  await updateFinishedEvent(dataSource, event, owner, 'failed', outcome, lastError, now)
}

async function finishOwned(
  dataSource: DataSource,
  event: NoahEsEvent,
  owner: Owner,
  status: 'succeeded' | 'ignored',
  outcome: string,
  lastError: string | null,
  now: Date,
): Promise<void> {
  await updateFinishedEvent(dataSource, event, owner, status, outcome, lastError, now)
}

async function updateFinishedEvent(
  dataSource: DataSource,
  event: NoahEsEvent,
  owner: Owner,
  status: NoahEsEvent['status'],
  outcome: string,
  lastError: string | null,
  now: Date,
): Promise<void> {
  await dataSource.query(
    `UPDATE noah_es_event
      SET status = ?, outcome = ?, last_error = ?, finished_at = ?, heartbeat_at = ?,
          claimed_by = NULL, run_id = NULL
      WHERE id = ? AND status = 'running' AND claimed_by = ? AND run_id = ?`,
    [status, outcome, lastError, now, now, event.id, owner.holder, owner.runId],
  )
}

async function audit(
  dataSource: DataSource,
  connectionId: number,
  orgId: number,
  action: 'noah_es.event.fetch' | 'noah_es.event.grant_refresh',
  outcome: string,
  eventId: string,
): Promise<void> {
  await appendNoahEsAuditFailOpen(dataSource, {
    phrase: NOAH_ES_EVENT_AUDIT_FAILED_PHRASE,
    event: {
      action,
      actorUserId: null,
      actorOrgId: orgId,
      effectiveOrgId: orgId,
      resourceType: 'noah_es_connection',
      resourceId: connectionId,
      details: { outcome },
      ipAddress: '127.0.0.1',
      requestPath: '/internal/noah-es-event-drain',
      requestMethod: 'POST',
    },
    outcome,
    noahEsEventId: eventId,
  })
}

async function countPending(
  dataSource: DataSource,
  connectionId: number,
  now: Date,
): Promise<number> {
  const rows = (await dataSource.query(
    `SELECT COUNT(*) AS n FROM noah_es_event
      WHERE connection_id = ? AND status = 'pending' AND available_at <= ?`,
    [connectionId, now],
  )) as Array<{ n: number | string }>
  return Number(rows[0]?.n ?? 0)
}

async function claimBatch(
  dataSource: DataSource,
  connectionId: number,
  limit: number,
  now: Date,
  owner: Owner,
): Promise<NoahEsEvent[]> {
  return dataSource.transaction(async (manager) => {
    const ids = (await manager.query(
      `SELECT id FROM noah_es_event
        WHERE connection_id = ? AND status = 'pending' AND available_at <= ?
        ORDER BY id ASC
        LIMIT ${Number(limit)}
        FOR UPDATE`,
      [connectionId, now],
    )) as Array<{ id: string }>
    if (ids.length === 0) return []
    const idList = ids.map((row) => row.id)
    await manager.getRepository(NoahEsEvent).update(
      { id: In(idList), status: 'pending' },
      {
        status: 'running',
        claimedAt: now,
        heartbeatAt: now,
        claimedBy: owner.holder,
        runId: owner.runId,
      },
    )
    return manager.getRepository(NoahEsEvent).find({ where: { id: In(idList) } })
  })
}

async function returnOwnedToPending(
  dataSource: DataSource,
  connectionId: number,
  owner: Owner,
  bumpAttempt: boolean,
): Promise<void> {
  await dataSource.query(
    `UPDATE noah_es_event
      SET status = 'pending',
          attempt = attempt + ?,
          available_at = CURRENT_TIMESTAMP(3),
          heartbeat_at = NULL,
          claimed_by = NULL,
          run_id = NULL
      WHERE connection_id = ? AND status = 'running' AND claimed_by = ? AND run_id = ?`,
    [bumpAttempt ? 1 : 0, connectionId, owner.holder, owner.runId],
  )
}

async function openEventRun(dataSource: DataSource, orgId: number): Promise<CdrIngestionRun> {
  const repo = dataSource.getRepository(CdrIngestionRun)
  const run = repo.create({
    orgId,
    ehrSystem: requireNoahEsEhrSystem().code,
    importMechanism: CDR_IMPORT_MECHANISM_BY_KEY.get('api_harvest')!.code,
    sourceRef: NOAH_ES_EVENT_DRAIN_SOURCE_REF,
    actorUserId: null,
    startedAt: new Date(),
    status: 'running',
    errorsSummary: {},
  })
  await repo.save(run)
  return run
}

async function collapsePractice(
  deps: {
    dataSource: DataSource
    holder: string
    harvest: NoahEsEventHarvestPort
    settings: NoahEsEventPassSettings
    now?: () => Date
  },
  org: Org,
  connectionId: number,
): Promise<boolean> {
  const now = deps.now?.() ?? new Date()
  const maxRows = (await deps.dataSource.query(
    `SELECT COALESCE(MAX(id), 0) AS maxId FROM noah_es_event
      WHERE connection_id = ? AND status = 'pending'`,
    [connectionId],
  )) as Array<{ maxId: string | number }>
  const maxEventId = String(maxRows[0]?.maxId ?? '0')
  const acquired = await acquireOrgIngestLease(deps.dataSource, {
    orgId: org.id,
    holder: deps.holder,
    class: 'collapse',
    countTowardCap: false,
    caps: { maxConcurrent: 1, maxConcurrentHeavy: 1 },
    collapseCap: deps.settings.collapseCap,
    now,
  })
  if (!acquired.ok) return false
  try {
    const status = await deps.harvest.runCollapse(org.slug, org.id, {
      holder: deps.holder,
      throwIfAborted: () => {
        if (!isAcceptingNewIngest()) {
          throw new Error('ingest_closed')
        }
      },
      renew: async () => {
        await renewOrgIngestLease(deps.dataSource, org.id, deps.holder, { now: new Date() })
      },
      release: async () => {
        await releaseOrgIngestLease(deps.dataSource, org.id, deps.holder)
      },
    })
    if (status === 'succeeded' || status === 'partial') {
      await deps.dataSource.query(
        `UPDATE noah_es_event
          SET status = 'collapsed', outcome = 'collapsed', finished_at = ?,
              claimed_by = NULL, run_id = NULL
          WHERE connection_id = ? AND status = 'pending' AND id <= ?`,
        [new Date(), connectionId, maxEventId],
      )
      return true
    }
    return false
  } finally {
    await releaseOrgIngestLease(deps.dataSource, org.id, deps.holder)
  }
}

/** Shutdown: this holder's running rows go back to pending with attempt + 1. */
export async function reclaimRunningNoahEsEvents(
  dataSource: DataSource,
  holder: string,
): Promise<void> {
  await dataSource.query(
    `UPDATE noah_es_event
      SET status = 'pending', attempt = attempt + 1, available_at = CURRENT_TIMESTAMP(3),
          heartbeat_at = NULL, claimed_by = NULL, run_id = NULL
      WHERE status = 'running' AND claimed_by = ?`,
    [holder],
  )
}

export async function deleteExpiredNoahEsEchoes(dataSource: DataSource, now: Date): Promise<void> {
  await dataSource.query(`DELETE FROM noah_es_write_echo WHERE expires_at <= ?`, [now])
}

export async function reclaimStaleNoahEsEvents(dataSource: DataSource, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - NOAH_ES_EVENT_HEARTBEAT_STALE_MS)
  await dataSource.query(
    `UPDATE noah_es_event
      SET status = 'pending', attempt = attempt + 1, available_at = ?,
          heartbeat_at = NULL, claimed_by = NULL, run_id = NULL
      WHERE status = 'running' AND (heartbeat_at IS NULL OR heartbeat_at < ?)`,
    [now, cutoff],
  )
}

function audiogramActionNeedsFormat502(body: unknown): boolean {
  if (readNoahEsActionDataType(body) !== NOAH_ES_AUDIOGRAM_DATA_TYPE_CODE) return false
  if (body == null || typeof body !== 'object' || Array.isArray(body)) return false
  const record = body as Record<string, unknown>
  const data = record.data ?? record.Data
  if (data == null || typeof data !== 'object' || Array.isArray(data)) return false
  const legacy =
    (data as Record<string, unknown>).legacyData ?? (data as Record<string, unknown>).LegacyData
  if (legacy == null || typeof legacy !== 'object' || Array.isArray(legacy)) return false
  const encoded =
    (legacy as Record<string, unknown>).base64EncodedData ??
    (legacy as Record<string, unknown>).Base64EncodedData
  return typeof encoded === 'string' && encoded.length > 0
}

/** A dead event-drain run must not block other ingest for six hours. */
export async function interruptStaleNoahEsEventRuns(
  dataSource: DataSource,
  now: Date,
): Promise<void> {
  const cutoff = new Date(now.getTime() - NOAH_ES_EVENT_HEARTBEAT_STALE_MS)
  await dataSource.query(
    `UPDATE cdr_ingestion_run
      SET status = 'interrupted', finished_at = ?
      WHERE status = 'running' AND source_ref = ? AND updated_at < ?`,
    [now, NOAH_ES_EVENT_DRAIN_SOURCE_REF, cutoff],
  )
}
