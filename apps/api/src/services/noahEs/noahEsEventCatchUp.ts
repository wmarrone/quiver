import type { DataSource } from 'typeorm'
import { getNoahEsHimsaTarget } from '../../config/env'
import { generateSlug } from '@quiver/types'
import { NoahEsConnection } from '../../entities/NoahEsConnection'
import { ScheduledWorkItem } from '../../entities/ScheduledWorkItem'
import type { PlatformSettingsService } from '../platformSettings/PlatformSettingsService'
import { allowlistedHttpsUrl } from './allowlist'
import { createProductionNoahEsStack, noahEsFieldCipher } from './noahEsProduction'
import {
  createNoahEsSystemGrantAudit,
  deleteExpiredNoahEsEchoes,
  interruptStaleNoahEsEventRuns,
  reclaimStaleNoahEsEvents,
  runNoahEsEventPass,
} from './noahEsEventDrain'
import { TypeOrmNoahEsStore } from './noahEsStore'
import { noahEsWebhookEndpoint, syncNoahEsEventSubscription } from './noahEsSubscription'
import type { SecretsLoader } from '../secrets/SecretsLoader'
import type { EncryptedFieldService } from '../crypto/EncryptedFieldService'

const CONNECTED = new Set(['connected_full', 'connected_partial'])

/**
 * Floor for event drain. Deletes expired echoes, reclaims stale event rows,
 * reads due subscriptions, and enqueues one light job per practice that has
 * pending events. The tick then walks that kind on its own, not inside the
 * shared work-queue batch.
 */
export type NoahEsCatchUpDeps = {
  dataSource: DataSource
  platformSettings: PlatformSettingsService
  secrets: SecretsLoader
  encryptedFields: EncryptedFieldService
  now: Date
}

export async function prepareNoahEsEventCatchUp(deps: NoahEsCatchUpDeps): Promise<void> {
  await deleteExpiredNoahEsEchoes(deps.dataSource, deps.now)
  await reclaimStaleNoahEsEvents(deps.dataSource, deps.now)
  await interruptStaleNoahEsEventRuns(deps.dataSource, deps.now)
  const stack = productionStack(deps)
  await readDueSubscriptions(deps, stack)
  await deleteDisconnectedSubscriptions(deps, stack)
  await registerMissingSubscriptions(deps, stack)
  await enqueueDueDrains(deps.dataSource, deps.now)
  await logIngestHealth(deps.dataSource, deps.platformSettings, deps.now)
}

export async function runNoahEsCatchUpForOrg(input: {
  dataSource: DataSource
  orgId: number
  holder: string
  secrets: SecretsLoader
  encryptedFields: EncryptedFieldService
}): Promise<{ outcome: string; counts: Record<string, number> }> {
  const connection = await input.dataSource.getRepository(NoahEsConnection).findOne({
    where: { orgId: input.orgId },
  })
  if (connection == null) return { outcome: 'not_connected', counts: {} }
  const settings = await noahEsPassSettings(input.dataSource)
  const stack = productionStack(input)
  if (stack == null) return { outcome: 'not_configured', counts: {} }
  return runNoahEsEventPass({
    dataSource: input.dataSource,
    holder: input.holder,
    connectionSlug: connection.slug,
    settings,
    api: { fetchEventResource: (url) => stack.api.fetchEventResource(url) },
    harvest: {
      persistPatient: (patient) => stack.harvest.persistPatient(patient),
      runCollapse: (orgSlug, orgId, lease) => stack.harvest.runCollapse(orgSlug, orgId, lease),
    },
    connections: {
      readGrantForHarvest: (orgSlug, trigger) =>
        stack.connection.readGrantForHarvest(
          orgSlug,
          createNoahEsSystemGrantAudit(input.dataSource, trigger ?? 'event_drain'),
          { trigger: trigger ?? 'event_drain' },
        ),
      readSavedGrant: (orgSlug) => stack.connection.readSavedGrant(orgSlug),
    },
  })
}

export async function enqueueDueDrains(dataSource: DataSource, now: Date): Promise<void> {
  const rows = (await dataSource.query(
    `SELECT DISTINCT c.org_id AS orgId
      FROM noah_es_event e
      INNER JOIN noah_es_connection c ON c.id = e.connection_id
      WHERE e.status = 'pending'
        AND e.available_at <= ?
        AND c.operator_status IN ('connected_full', 'connected_partial')`,
    [now],
  )) as Array<{ orgId: number }>
  const repo = dataSource.getRepository(ScheduledWorkItem)
  for (const row of rows) {
    const existing = await repo.findOne({
      where: { orgId: row.orgId, kind: 'noah_es.drain_events', status: 'pending' },
    })
    if (existing != null) continue
    const item = repo.create({
      orgId: row.orgId,
      slug: generateSlug(),
      kind: 'noah_es.drain_events',
      status: 'pending',
      payloadJson: {},
      attempt: 0,
      availableAt: now,
    })
    await repo.save(item)
  }
}

async function readDueSubscriptions(
  deps: NoahEsCatchUpDeps,
  stack: ReturnType<typeof createProductionNoahEsStack> | null,
): Promise<void> {
  if (stack == null) return
  const { dataSource, platformSettings, now } = deps
  const interval = await platformSettings.getNoahEsSubscriptionCheckIntervalMinutes()
  const connections = await dataSource.getRepository(NoahEsConnection).find()
  for (const connection of connections) {
    if (!CONNECTED.has(connection.operatorStatus)) continue
    if (
      connection.eventSubscriptionId == null ||
      connection.tenantId == null ||
      connection.apiBaseUrl == null
    ) {
      continue
    }
    const checked = connection.subscriptionCheckedAt?.getTime() ?? 0
    if (now.getTime() - checked < interval * 60_000) continue
    if (stack.api.readEventSubscription == null) continue
    if (!storedApiBaseIsAllowlisted(connection.apiBaseUrl)) {
      skipUnlistedApiBase(connection.id)
      continue
    }
    try {
      const read = await stack.api.readEventSubscription({
        apiBaseUrl: connection.apiBaseUrl,
        tenantId: connection.tenantId,
        subscriptionId: connection.eventSubscriptionId,
      })
      const expected = noahEsWebhookEndpoint(connection.slug)
      if (!read.found || (read.endpointUrl != null && read.endpointUrl !== expected)) {
        connection.eventSubscriptionState = 'missing'
      } else {
        connection.eventSubscriptionState = 'active'
        connection.subscriptionLastError = null
      }
      connection.subscriptionCheckedAt = now
      await dataSource.getRepository(NoahEsConnection).save(connection)
    } catch (err) {
      console.error('NOAH ES subscription read failed', err instanceof Error ? err.name : 'error')
    }
  }
}

async function logIngestHealth(
  dataSource: DataSource,
  platformSettings: PlatformSettingsService,
  now: Date,
): Promise<void> {
  const alarmSeconds = await platformSettings.getNoahEsEventBacklogAlarmSeconds()
  const connections = await dataSource.getRepository(NoahEsConnection).find()
  for (const connection of connections) {
    if (!CONNECTED.has(connection.operatorStatus)) continue
    const state = connection.eventSubscriptionState
    const subscriptionsOn = getNoahEsHimsaTarget().eventSubscriptions
    const subscriptionBad =
      subscriptionsOn && (state === 'not_registered' || state === 'missing' || state === 'failed')
    const oldest = (await dataSource.query(
      `SELECT MIN(created_at) AS oldest FROM noah_es_event
        WHERE connection_id = ? AND status = 'pending'`,
      [connection.id],
    )) as Array<{ oldest: Date | string | null }>
    const oldestAt = oldest[0]?.oldest == null ? null : new Date(oldest[0].oldest)
    const ageSeconds =
      oldestAt == null ? 0 : Math.floor((now.getTime() - oldestAt.getTime()) / 1000)
    if (subscriptionBad || ageSeconds >= alarmSeconds) {
      console.error(
        `[noah-es] event ingest unhealthy connection=${connection.id} subscription=${state ?? 'not_registered'} backlogAgeSeconds=${ageSeconds}`,
      )
    }
  }
}

async function noahEsPassSettings(dataSource: DataSource): Promise<{
  claimBatch: number
  collapseThreshold: number
  eventCap: number
  collapseCap: number
}> {
  const { PlatformSettingsService } = await import('../platformSettings/PlatformSettingsService.js')
  const settings = new PlatformSettingsService(dataSource)
  const group = await settings.getNoahEs()
  return {
    claimBatch: group.eventDrainClaimBatch,
    collapseThreshold: group.eventBurstCollapseThreshold,
    eventCap: group.maxConcurrentEventDrains,
    collapseCap: group.maxConcurrentCollapses,
  }
}

async function deleteDisconnectedSubscriptions(
  deps: NoahEsCatchUpDeps,
  stack: ReturnType<typeof createProductionNoahEsStack> | null,
): Promise<void> {
  if (stack == null || stack.api.deleteEventSubscription == null) return
  const connections = await deps.dataSource.getRepository(NoahEsConnection).find()
  for (const connection of connections) {
    if (CONNECTED.has(connection.operatorStatus)) continue
    if (
      connection.eventSubscriptionId == null ||
      connection.tenantId == null ||
      connection.apiBaseUrl == null
    ) {
      continue
    }
    if (!storedApiBaseIsAllowlisted(connection.apiBaseUrl)) {
      skipUnlistedApiBase(connection.id)
      continue
    }
    try {
      await stack.api.deleteEventSubscription({
        apiBaseUrl: connection.apiBaseUrl,
        tenantId: connection.tenantId,
        subscriptionId: connection.eventSubscriptionId,
      })
      connection.eventSubscriptionId = null
      connection.eventSubscriptionEndpointUrl = null
      connection.eventSubscriptionEventsHash = null
      connection.eventSubscriptionState = 'not_registered'
      connection.subscriptionLastError = null
      await deps.dataSource.getRepository(NoahEsConnection).save(connection)
    } catch (err) {
      console.error('NOAH ES subscription delete failed', err instanceof Error ? err.name : 'error')
    }
  }
}

async function registerMissingSubscriptions(
  deps: NoahEsCatchUpDeps,
  stack: ReturnType<typeof createProductionNoahEsStack> | null,
): Promise<void> {
  if (stack == null || !getNoahEsHimsaTarget().eventSubscriptions) return
  const connections = await deps.dataSource.getRepository(NoahEsConnection).find()
  const store = new TypeOrmNoahEsStore(deps.dataSource)
  for (const connection of connections) {
    if (!CONNECTED.has(connection.operatorStatus)) continue
    const state = connection.eventSubscriptionState
    if (state != null && state !== 'not_registered') continue
    if (connection.tenantId == null || connection.apiBaseUrl == null) continue
    if (!storedApiBaseIsAllowlisted(connection.apiBaseUrl)) {
      skipUnlistedApiBase(connection.id)
      continue
    }
    await syncNoahEsEventSubscription({
      connection,
      apiBaseUrl: connection.apiBaseUrl,
      store,
      cipher: noahEsFieldCipher(deps.encryptedFields),
      api: stack.api,
    })
  }
}

function storedApiBaseIsAllowlisted(apiBaseUrl: string): boolean {
  return allowlistedHttpsUrl(apiBaseUrl, getNoahEsHimsaTarget().apiHosts) != null
}

function skipUnlistedApiBase(connectionId: number): void {
  console.error(
    `[noah-es] subscription skipped stored API address is not on the target allowlist connection=${connectionId}`,
  )
}

function productionStack(input: {
  dataSource: DataSource
  secrets: SecretsLoader
  encryptedFields: EncryptedFieldService
}): ReturnType<typeof createProductionNoahEsStack> | null {
  try {
    if (getNoahEsHimsaTarget().apiBaseUrl.trim() === '') return null
    return createProductionNoahEsStack(input)
  } catch (err) {
    console.error('NOAH ES catch-up stack unavailable', err instanceof Error ? err.name : 'error')
    return null
  }
}
