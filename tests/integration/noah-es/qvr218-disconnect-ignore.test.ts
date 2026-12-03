import { expect, it, vi } from 'vitest'
import { generateSlug, noahEsRequestedGrantOrder, ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '@api-src/db/data-source'
import { NoahEsConnection } from '@api-src/entities/NoahEsConnection'
import { NoahEsEvent, type NoahEsEventStatus } from '@api-src/entities/NoahEsEvent'
import { Org } from '@api-src/entities/Org'
import { ScheduledWorkItem } from '@api-src/entities/ScheduledWorkItem'
import type { NoahEsApiClientPort } from '@api-src/services/noahEs/NoahEsApiClient'
import {
  NoahEsConnectionService,
  type NoahEsFieldCipher,
} from '@api-src/services/noahEs/noahEsConnectionService'
import { enqueueDueDrains } from '@api-src/services/noahEs/noahEsEventCatchUp'
import {
  runNoahEsEventPass,
  type NoahEsEventGrantPort,
} from '@api-src/services/noahEs/noahEsEventDrain'
import { compactGrantSnapshot } from '@api-src/services/noahEs/grantSnapshot'
import { TypeOrmNoahEsStore } from '@api-src/services/noahEs/noahEsStore'
import { resetIngestRunRegistryForTests } from '@api-src/services/cdr/ingestRunRegistry'
import { describeDb } from '../setup'

const API = 'https://api.qa.eu.noah-es.com'
const PORTAL = 'https://portal.qa.eu.noah-es.com/ManageAppConnections/Approve'
const TENANT = 'tenant-qvr218'
const WHEN = new Date('2026-12-02T15:00:00.000Z')
const EARLIER = new Date('2026-11-01T12:00:00.000Z')
const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code

const cipher: NoahEsFieldCipher = {
  encrypt: async (plaintext) => plaintext,
  decrypt: async (ciphertext) => ciphertext,
}

function fullGrantBody(): {
  patientFields: Array<{ field: string; access: string }>
  dataTypes: Array<{ dataType: number; access: string }>
  userAccountAccessLevels: Array<{ accessLevel: string; access: string }>
} {
  const patientFields: Array<{ field: string; access: string }> = []
  const dataTypes: Array<{ dataType: number; access: string }> = []
  const userAccountAccessLevels: Array<{ accessLevel: string; access: string }> = []
  for (const name of noahEsRequestedGrantOrder()) {
    if (name === 'Advanced' || name === 'Basic') {
      userAccountAccessLevels.push({ accessLevel: name, access: 'Granted' })
    } else if (/^\d+$/.test(name)) {
      dataTypes.push({ dataType: Number(name), access: 'Granted' })
    } else {
      patientFields.push({ field: name, access: 'Granted' })
    }
  }
  return { patientFields, dataTypes, userAccountAccessLevels }
}

async function makeOrg(label: string): Promise<Org> {
  const org = new Org()
  org.name = `NOAH ${label} ${generateSlug()}`
  org.type = PRACTICE
  org.isHipaaCe = true
  org.deactivatedAt = null
  org.ehrSystem = 1
  org.ehrPracticeId = generateSlug()
  return AppDataSource.getRepository(Org).save(org)
}

async function makeConnection(
  orgId: number,
  operatorStatus: NoahEsConnection['operatorStatus'],
  options?: { withGrant?: boolean },
): Promise<NoahEsConnection> {
  const connection = new NoahEsConnection()
  connection.orgId = orgId
  connection.operatorStatus = operatorStatus
  connection.deactivatedAt = null
  connection.tenantId = TENANT
  connection.apiBaseUrl = API
  if (options?.withGrant) {
    connection.grantSnapshotCiphertext = compactGrantSnapshot([
      { name: 'LastName', status: 'Granted' },
    ])
    connection.grantSnapshotFetchedAt = EARLIER
  }
  return AppDataSource.getRepository(NoahEsConnection).save(connection)
}

async function makeEvent(
  connectionId: number,
  input: {
    notificationEventId: string
    status: NoahEsEventStatus
    outcome: string | null
    claimedBy?: string | null
    runId?: string | null
    finishedAt?: Date | null
  },
): Promise<NoahEsEvent> {
  const event = new NoahEsEvent()
  event.connectionId = connectionId
  event.notificationEventId = input.notificationEventId
  event.eventType = 'PatientUpdated'
  event.status = input.status
  event.outcome = input.outcome
  event.attempt = 0
  event.availableAt = WHEN
  event.tenantId = TENANT
  event.resourceId = input.notificationEventId
  event.claimedBy = input.claimedBy ?? null
  event.runId = input.runId ?? null
  event.finishedAt = input.finishedAt ?? null
  event.lastError = null
  return AppDataSource.getRepository(NoahEsEvent).save(event)
}

async function reload(connectionId: number): Promise<Map<string, NoahEsEvent>> {
  const rows = await AppDataSource.getRepository(NoahEsEvent).find({
    where: { connectionId },
  })
  return new Map(rows.map((row) => [row.notificationEventId, row]))
}

function service(api: NoahEsApiClientPort): NoahEsConnectionService {
  return new NoahEsConnectionService({
    store: new TypeOrmNoahEsStore(AppDataSource),
    cipher,
    api,
    config: {
      apiBaseUrl: API,
      apiHosts: ['api.qa.eu.noah-es.com'],
      portalHosts: ['portal.qa.eu.noah-es.com'],
    },
    now: () => WHEN,
  })
}

describeDb('QVR-218 disconnect ignore SQL on MySQL', () => {
  it('ignores pending and claimed rows on revoke and leaves them ignored after reconnect', async () => {
    const org = await makeOrg('revoke')
    const connection = await makeConnection(org.id, 'connected_full', { withGrant: true })
    await makeEvent(connection.id, {
      notificationEventId: 'pending-row',
      status: 'pending',
      outcome: null,
    })
    await makeEvent(connection.id, {
      notificationEventId: 'owned-row',
      status: 'running',
      outcome: null,
      claimedBy: 'claim-holder',
      runId: 'run-owned-1',
    })
    await makeEvent(connection.id, {
      notificationEventId: 'unclaimed-running',
      status: 'running',
      outcome: null,
    })
    await makeEvent(connection.id, {
      notificationEventId: 'succeeded-row',
      status: 'succeeded',
      outcome: 'created',
      finishedAt: EARLIER,
    })

    let granted = false
    const api: NoahEsApiClientPort = {
      appConnectionRequest: async () => ({
        appConnectionId: 'app-qvr218',
        appPortalUrl: PORTAL,
      }),
      getCurrentDataAccess: async () =>
        granted
          ? { status: 200 as const, body: fullGrantBody() }
          : { status: 404 as const, body: null },
      listPatients: async () => ({ kind: 'empty' as const }),
      openPatient: async () => true,
      upsertEventSubscription: async () => ({
        subscriptionId: 'sub-qvr218',
        endpointUrl: null,
      }),
      deleteEventSubscription: async () => undefined,
    }
    const connections = service(api)

    const revoked = await connections.refresh(org.slug)
    expect(revoked.operatorStatus).toBe('revoked')
    const afterRevoke = await reload(connection.id)
    expect(afterRevoke.get('pending-row')).toMatchObject({
      status: 'ignored',
      outcome: 'practice_not_connected',
      lastError: null,
      claimedBy: null,
      runId: null,
    })
    expect(afterRevoke.get('owned-row')).toMatchObject({
      status: 'ignored',
      outcome: 'practice_not_connected',
      lastError: null,
      claimedBy: null,
      runId: null,
    })
    expect(afterRevoke.get('pending-row')?.finishedAt?.toISOString()).toBe(WHEN.toISOString())
    expect(afterRevoke.get('owned-row')?.finishedAt?.toISOString()).toBe(WHEN.toISOString())
    expect(afterRevoke.get('unclaimed-running')).toMatchObject({
      status: 'running',
      outcome: null,
      claimedBy: null,
      runId: null,
    })
    expect(afterRevoke.get('succeeded-row')).toMatchObject({
      status: 'succeeded',
      outcome: 'created',
      lastError: null,
    })
    expect(afterRevoke.get('succeeded-row')?.finishedAt?.toISOString()).toBe(EARLIER.toISOString())

    const reconnecting = await connections.update(org.slug, 1)
    expect(reconnecting.operatorStatus).toBe('pending_approval')
    granted = true
    const reconnected = await connections.refresh(org.slug)
    expect(reconnected.operatorStatus).toBe('connected_full')

    const afterReconnect = await reload(connection.id)
    expect(afterReconnect.get('pending-row')).toMatchObject({
      status: 'ignored',
      outcome: 'practice_not_connected',
    })
    expect(afterReconnect.get('owned-row')).toMatchObject({
      status: 'ignored',
      outcome: 'practice_not_connected',
    })
    expect(afterReconnect.get('succeeded-row')).toMatchObject({
      status: 'succeeded',
      outcome: 'created',
    })
    expect(afterReconnect.get('succeeded-row')?.finishedAt?.toISOString()).toBe(
      EARLIER.toISOString(),
    )
    expect(afterReconnect.get('unclaimed-running')?.status).toBe('running')
  })

  it('ignores pending and claimed rows through the drain when the practice is already revoked', async () => {
    const org = await makeOrg('drain')
    const connection = await makeConnection(org.id, 'revoked')
    await makeEvent(connection.id, {
      notificationEventId: 'drain-pending',
      status: 'pending',
      outcome: null,
    })
    await makeEvent(connection.id, {
      notificationEventId: 'drain-owned',
      status: 'running',
      outcome: null,
      claimedBy: 'claim-holder',
      runId: 'run-owned-2',
    })
    await makeEvent(connection.id, {
      notificationEventId: 'drain-succeeded',
      status: 'succeeded',
      outcome: 'created',
      finishedAt: EARLIER,
    })
    resetIngestRunRegistryForTests()
    const grant: NoahEsEventGrantPort = {
      readGrantForHarvest: async () => {
        throw new Error('disconnected drain must not re-read the grant')
      },
      readSavedGrant: async () => {
        throw new Error('disconnected drain must not read the saved grant')
      },
    }
    const result = await runNoahEsEventPass({
      dataSource: AppDataSource,
      holder: `qvr218-drain-${org.id}`,
      connectionSlug: connection.slug,
      settings: { claimBatch: 25, collapseThreshold: 200, eventCap: 2, collapseCap: 1 },
      api: { fetchEventResource: async () => ({ kind: 'forbidden' as const }) },
      harvest: { persistPatient: vi.fn(), runCollapse: vi.fn(async () => 'succeeded' as const) },
      connections: grant,
      now: () => WHEN,
    })
    expect(result).toEqual({ outcome: 'not_connected', counts: {} })
    const rows = await reload(connection.id)
    expect(rows.get('drain-pending')).toMatchObject({
      status: 'ignored',
      outcome: 'practice_not_connected',
      lastError: null,
      claimedBy: null,
      runId: null,
    })
    expect(rows.get('drain-owned')).toMatchObject({
      status: 'ignored',
      outcome: 'practice_not_connected',
      lastError: null,
      claimedBy: null,
      runId: null,
    })
    expect(rows.get('drain-succeeded')).toMatchObject({
      status: 'succeeded',
      outcome: 'created',
    })
    expect(rows.get('drain-succeeded')?.finishedAt?.toISOString()).toBe(EARLIER.toISOString())
  })

  it('enqueues a drain for a connected practice and skips a revoked one', async () => {
    const connectedOrg = await makeOrg('enqueue-connected')
    const revokedOrg = await makeOrg('enqueue-revoked')
    const connected = await makeConnection(connectedOrg.id, 'connected_full')
    const revoked = await makeConnection(revokedOrg.id, 'revoked')
    await makeEvent(connected.id, {
      notificationEventId: 'due-connected',
      status: 'pending',
      outcome: null,
    })
    await makeEvent(revoked.id, {
      notificationEventId: 'due-revoked',
      status: 'pending',
      outcome: null,
    })

    await enqueueDueDrains(AppDataSource, WHEN)

    const items = await AppDataSource.getRepository(ScheduledWorkItem).find({
      where: { kind: 'noah_es.drain_events', status: 'pending' },
    })
    const orgIds = items.map((item) => item.orgId)
    expect(orgIds).toContain(connectedOrg.id)
    expect(orgIds).not.toContain(revokedOrg.id)
    expect(items.filter((item) => item.orgId === connectedOrg.id)).toHaveLength(1)
  })
})
