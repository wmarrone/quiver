import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { ORG_TYPES, type NoahEsOperatorStatus } from '@quiver/types'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { CdrPatient } from '../../../entities/CdrPatient'
import { NoahEsConnection } from '../../../entities/NoahEsConnection'
import { NoahEsEvent, type NoahEsEventStatus } from '../../../entities/NoahEsEvent'
import { Org } from '../../../entities/Org'
import { ScheduledWorkItem } from '../../../entities/ScheduledWorkItem'
import { MemoryNoahEsStore } from '../../../__tests__/noahEs/memoryNoahEsStore'
import { appendAuditEvent } from '../../audit/AuditLogWriter'
import { isAcceptingNewIngest } from '../../cdr/ingestRunRegistry'
import { acquireOrgIngestLease } from '../../cdr/orgIngestLease'
import { getPlatformStatus } from '../../operator/platformStatusService'
import type { NoahEsApiClientPort } from '../NoahEsApiClient'
import { NoahEsHarvestService } from '../NoahEsHarvestService'
import {
  NoahEsConnectionService,
  type NoahEsAuditEvent,
  type NoahEsFieldCipher,
} from '../noahEsConnectionService'
import { enqueueDueDrains } from '../noahEsEventCatchUp'
import {
  createNoahEsSystemGrantAudit,
  runNoahEsEventPass,
  type NoahEsEventHarvestPort,
  type NoahEsEventReadClient,
} from '../noahEsEventDrain'
import { runNoahEsBackfill } from '../noahEsHarvestLoop'
import { noahEsHarvestIdempotencyKey } from '../noahEsHarvestHttp'
import * as actionWrite from '../noahEsActionWrite'
import { noahEsRequestedGrantOrder } from '@quiver/types'

vi.mock('../../cdr/orgIngestLease', async () => {
  const actual = await vi.importActual('../../cdr/orgIngestLease')
  return {
    ...actual,
    acquireOrgIngestLease: vi.fn(async () => ({ ok: true })),
    releaseOrgIngestLease: vi.fn(async () => undefined),
    renewOrgIngestLease: vi.fn(async () => undefined),
  }
})

vi.mock('../../cdr/ingestRunRegistry', () => ({
  isAcceptingNewIngest: vi.fn(() => true),
  registerInFlightIngest: vi.fn(),
  unregisterInFlightIngest: vi.fn(),
  assertAcceptingNewIngest: vi.fn(),
}))

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn(async () => undefined),
}))

const AUD_CODE = ORG_TYPES.find((t) => t.key === 'aud_practice')!.code
const BASE = 'https://api.qa.eu.noah-es.com'
const PORTAL = 'https://portal.qa.eu.noah-es.com/ManageAppConnections/Approve?id=conn-1'
const TENANT_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const PATIENT_GUID = '11111111-1111-1111-1111-111111111111'
const ACTION_1 = '22222222-2222-2222-2222-222222222222'
const ACTION_2 = '33333333-3333-3333-3333-333333333333'
const SESSION_1 = '44444444-4444-4444-4444-444444444444'

const passSettings = {
  claimBatch: 25,
  collapseThreshold: 200,
  eventCap: 2,
  collapseCap: 1,
}

const passthroughCipher: NoahEsFieldCipher = {
  encrypt: async (plaintext) => plaintext,
  decrypt: async (ciphertext) => ciphertext,
}

function fullGrantBody(overrides: Record<string, 'Granted' | 'Denied'> = {}) {
  const order = noahEsRequestedGrantOrder()
  const patientFields: Array<{ field: string; access: string }> = []
  const dataTypes: Array<{ dataType: number; access: string }> = []
  const userAccountAccessLevels: Array<{ accessLevel: string; access: string }> = []
  for (const name of order) {
    const access = overrides[name] ?? 'Granted'
    if (name === 'Advanced' || name === 'Basic') {
      userAccountAccessLevels.push({ accessLevel: name, access })
    } else if (/^\d+$/.test(name)) {
      dataTypes.push({ dataType: Number(name), access })
    } else {
      patientFields.push({ field: name, access })
    }
  }
  return {
    patientFields,
    dataTypes,
    userAccountAccessLevels,
  }
}

function makeStoredEvent(overrides: Partial<NoahEsEvent> = {}): NoahEsEvent {
  return Object.assign(new NoahEsEvent(), {
    id: '1',
    connectionId: 7,
    notificationEventId: 'evt-1',
    eventType: 'ActionUpdated',
    status: 'pending' as NoahEsEventStatus,
    outcome: null,
    attempt: 0,
    availableAt: new Date('2026-12-01T12:00:00.000Z'),
    href: `${BASE}/${TENANT_ID}/api/Patients/${PATIENT_GUID}/${SESSION_1}/action/${ACTION_1}`,
    resourceId: ACTION_1,
    correlationId: null,
    tenantId: TENANT_ID,
    lastError: null,
    claimedBy: null,
    runId: null,
    finishedAt: null,
    ...overrides,
  })
}

function createStatefulEventDb(input: {
  connection: NoahEsConnection
  events: NoahEsEvent[]
  patient?: CdrPatient | null
}) {
  const org = Object.assign(new Org(), {
    id: input.connection.orgId,
    slug: 'practice',
    type: AUD_CODE,
  })
  const patient =
    'patient' in input
      ? input.patient
      : Object.assign(new CdrPatient(), {
          id: 10,
          orgId: org.id,
          noahPatientGuid: PATIENT_GUID,
        })
  let runSeq = 1
  const runs: CdrIngestionRun[] = []
  const repos = new Map<unknown, Record<string, unknown>>()
  repos.set(NoahEsConnection, {
    findOne: async () => input.connection,
  })
  repos.set(Org, {
    findOne: async () => org,
    findOneByOrFail: async () => org,
  })
  repos.set(CdrPatient, {
    findOne: async () => patient ?? null,
  })
  repos.set(CdrIngestionRun, {
    create: (row: object) =>
      Object.assign(new CdrIngestionRun(), { id: `run-${runSeq++}`, ...row }),
    save: async (row: CdrIngestionRun) => {
      if (!runs.includes(row)) runs.push(row)
      return row
    },
    update: async () => undefined,
  })
  repos.set(NoahEsEvent, {
    update: async (
      where: { id?: { _value?: string[] }; status?: string },
      patch: Partial<NoahEsEvent>,
    ) => {
      const ids = new Set(where.id?._value ?? [])
      for (const row of input.events) {
        if (
          (ids.size === 0 || ids.has(row.id)) &&
          (where.status == null || row.status === where.status)
        ) {
          Object.assign(row, patch)
        }
      }
    },
    find: async (where: { where?: { id?: { _value?: string[] } } }) => {
      const ids = new Set(where.where?.id?._value ?? [])
      return input.events.filter((row) => ids.has(row.id))
    },
  })

  const dataSource = {
    getRepository: (entity: unknown) => repos.get(entity),
    query: async (text: string, params: unknown[] = []) => {
      if (text.includes('SELECT COUNT(*) AS n FROM noah_es_event')) {
        const now = params[1] as Date
        const n = input.events.filter(
          (row) => row.status === 'pending' && row.availableAt.getTime() <= now.getTime(),
        ).length
        return [{ n }]
      }
      if (text.includes('SELECT id FROM noah_es_event')) {
        const now = params[1] as Date
        return input.events
          .filter((row) => row.status === 'pending' && row.availableAt.getTime() <= now.getTime())
          .map((row) => ({ id: row.id }))
      }
      if (
        text.includes("SET status = 'ignored'") &&
        text.includes("outcome = 'practice_not_connected'")
      ) {
        const now = params[0] as Date
        const specificOwner = text.includes('claimed_by = ?')
        const anyClaimed =
          text.includes('claimed_by IS NOT NULL') || text.includes('`claimed_by` IS NOT NULL')
        const holder = specificOwner ? String(params[3]) : null
        const runId = specificOwner ? String(params[4]) : null
        for (const row of input.events) {
          const isPending = row.status === 'pending'
          const isOwned =
            row.status === 'running' &&
            row.claimedBy != null &&
            row.runId != null &&
            (anyClaimed || (specificOwner && row.claimedBy === holder && row.runId === runId))
          if (isPending || isOwned) {
            row.status = 'ignored'
            row.outcome = 'practice_not_connected'
            row.lastError = null
            row.finishedAt = now
            row.claimedBy = null
            row.runId = null
          }
        }
        return []
      }
      if (text.includes('SET status = ?, outcome = ?, last_error = ?')) {
        const id = String(params[5])
        const holder = String(params[6])
        const runId = String(params[7])
        const target = input.events.find(
          (row) =>
            row.id === id &&
            row.status === 'running' &&
            row.claimedBy === holder &&
            row.runId === runId,
        )
        if (target != null) {
          target.status = String(params[0]) as NoahEsEventStatus
          target.outcome = params[1] == null ? null : String(params[1])
          target.lastError = params[2] == null ? null : String(params[2])
          target.finishedAt = params[3] as Date
          target.claimedBy = null
          target.runId = null
        }
        return []
      }
      if (text.includes('noah_es_write_echo')) return []
      return []
    },
    transaction: async (fn: (manager: unknown) => Promise<unknown>) => fn(dataSource),
    manager: { query: async () => [] },
  }

  return { dataSource: dataSource as unknown as DataSource, org, runs }
}

describe('QVR-218 HIMSA cert conformance (AC3, AC4, AC6, AC7, AC8)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(isAcceptingNewIngest).mockReturnValue(true)
    vi.mocked(acquireOrgIngestLease).mockResolvedValue({ ok: true } as never)
  })

  it('AC3: partial grant marks connected_partial and harvest skips denied data type without reading it', async () => {
    const store = new MemoryNoahEsStore()
    store.orgs.push({ id: 4, slug: 'practice', name: 'Practice', type: AUD_CODE })
    const api: NoahEsApiClientPort = {
      appConnectionRequest: vi.fn(async () => ({
        appConnectionId: 'app-1',
        appPortalUrl: PORTAL,
      })),
      getCurrentDataAccess: vi.fn(async () => ({
        status: 200 as const,
        body: fullGrantBody({ '1': 'Denied' }),
      })),
      listPatients: vi.fn(async () => ({ kind: 'empty' as const })),
      openPatient: vi.fn(async () => true),
    }
    const service = new NoahEsConnectionService({
      store,
      cipher: passthroughCipher,
      api,
      config: {
        apiBaseUrl: BASE,
        apiHosts: ['api.qa.eu.noah-es.com'],
        portalHosts: ['portal.qa.eu.noah-es.com'],
      },
    })

    await service.start('practice', 1, TENANT_ID)
    const refreshed = await service.refresh('practice')
    expect(refreshed.operatorStatus).toBe('connected_partial')
    expect(refreshed.grantSummary.denied).toContain('1')
    expect(refreshed.grantSummary.granted).toContain('16')

    const grant = await service.readGrantForHarvest('practice')
    expect(grant.connected).toBe(true)
    expect(grant.grantedDataTypeCodes).not.toContain(1)
    expect(grant.grantedDataTypeCodes).toContain(16)

    const getAction = vi.fn(async (_p: string, _s: string, actionId: string) => ({
      kind: 'ok' as const,
      body: { actionId, dataTypeCode: 16 },
    }))
    const harvest = await runNoahEsBackfill({
      pageSize: 10,
      runSlug: 'qvr218ac3runslug12345678',
      grantedDataTypes: new Set(grant.grantedDataTypeCodes),
      idempotencyKey: (skip) => noahEsHarvestIdempotencyKey('qvr218ac3runslug12345678', skip),
      searchPatients: async () => [{ patientId: PATIENT_GUID, firstName: 'Ada', lastName: 'Test' }],
      listSessions: async () => ({ kind: 'ok', items: [{ sessionId: SESSION_1 }] }),
      listActions: async () => ({
        kind: 'ok',
        items: [
          { actionId: ACTION_1, dataTypeCode: 1 },
          { actionId: ACTION_2, dataTypeCode: 16 },
        ],
      }),
      getAction,
      onPatient: async () => ({ kind: 'actions', match: 'created' }),
      onAction: async () => 'capture_only',
      throwIfAborted: () => undefined,
      heartbeat: async () => undefined,
    })

    expect(harvest.status).toBe('succeeded')
    expect(harvest.counts.actionsSkippedDenied).toBe(1)
    expect(harvest.counts.actionsCaptured).toBe(1)
    expect(getAction).toHaveBeenCalledTimes(1)
    expect(getAction).toHaveBeenCalledWith(PATIENT_GUID, SESSION_1, ACTION_2, 16)
  })

  it('AC4 + BH218R-4/5: post-grant removal stops harvest and closes event drain action as ignored/not_granted without writing or leaking body', async () => {
    const store = new MemoryNoahEsStore()
    store.orgs.push({ id: 4, slug: 'practice', name: 'Practice', type: AUD_CODE })
    let audiogramDenied = false
    const api: NoahEsApiClientPort = {
      appConnectionRequest: vi.fn(async () => ({
        appConnectionId: 'app-1',
        appPortalUrl: PORTAL,
      })),
      getCurrentDataAccess: vi.fn(async () => ({
        status: 200 as const,
        body: audiogramDenied ? fullGrantBody({ '1': 'Denied' }) : fullGrantBody(),
      })),
      listPatients: vi.fn(async () => ({ kind: 'empty' as const })),
      openPatient: vi.fn(async () => true),
    }
    const service = new NoahEsConnectionService({
      store,
      cipher: passthroughCipher,
      api,
      config: {
        apiBaseUrl: BASE,
        apiHosts: ['api.qa.eu.noah-es.com'],
        portalHosts: ['portal.qa.eu.noah-es.com'],
      },
    })
    await service.start('practice', 1, TENANT_ID)
    const full = await service.refresh('practice')
    expect(full.operatorStatus).toBe('connected_full')

    // Portal removes data type 1; batch has permissions notice followed by action event for type 1 (BH218R-4)
    audiogramDenied = true
    const connection = (await store.findConnectionByOrgId(4))!
    const events = [
      makeStoredEvent({
        id: '1',
        connectionId: connection.id,
        notificationEventId: 'perm-1',
        eventType: 'AppPermissionsUpdated',
        href: null,
        resourceId: null,
      }),
      makeStoredEvent({
        id: '2',
        connectionId: connection.id,
        notificationEventId: 'act-denied',
        eventType: 'ActionUpdated',
        resourceId: ACTION_1,
      }),
      makeStoredEvent({
        id: '3',
        connectionId: connection.id,
        notificationEventId: 'act-no-type',
        eventType: 'ActionUpdated',
        href: `${BASE}/${TENANT_ID}/api/Patients/${PATIENT_GUID}/${SESSION_1}/action/${ACTION_2}`,
        resourceId: ACTION_2,
      }),
    ]
    const db = createStatefulEventDb({ connection, events })
    const writeSpy = vi.spyOn(actionWrite, 'writeNoahEsAction')
    const secretPayloadMarker = 'SENSITIVE-ACTION-BODY-DO-NOT-STORE'
    const fetchEventResource = vi.fn(async (url: string) => {
      if (url.includes(ACTION_1)) {
        return {
          kind: 'ok' as const,
          body: { actionId: ACTION_1, dataTypeCode: 1, privateBlob: secretPayloadMarker },
        }
      }
      return {
        kind: 'ok' as const,
        body: { actionId: ACTION_2, privateBlob: secretPayloadMarker },
      }
    })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const result = await runNoahEsEventPass({
        dataSource: db.dataSource,
        holder: 'drain-test',
        connectionSlug: connection.slug,
        settings: passSettings,
        api: { fetchEventResource } as NoahEsEventReadClient,
        harvest: {
          persistPatient: vi.fn(),
          runCollapse: vi.fn(),
        } as unknown as NoahEsEventHarvestPort,
        connections: {
          readGrantForHarvest: (slug, trigger) =>
            service.readGrantForHarvest(
              slug,
              createNoahEsSystemGrantAudit(db.dataSource, trigger ?? 'event_drain'),
              { trigger: trigger ?? 'event_drain' },
            ),
          readSavedGrant: (slug) => service.readSavedGrant(slug),
        },
      })

      expect(result.outcome).toBe('succeeded')
      expect(connection.operatorStatus).toBe('connected_partial')
      expect(writeSpy).not.toHaveBeenCalled()
      expect(events[0]).toMatchObject({
        status: 'succeeded',
        outcome: 'grant_refresh',
        lastError: null,
      })
      expect(events[1]).toMatchObject({
        status: 'ignored',
        outcome: 'not_granted',
        lastError: null,
      })
      expect(events[2]).toMatchObject({
        status: 'ignored',
        outcome: 'not_granted',
        lastError: null,
      })

      // BH218R-5: no dropped body content in event rows, audit details, or logs
      expect(JSON.stringify(events)).not.toContain(secretPayloadMarker)
      expect(JSON.stringify(vi.mocked(appendAuditEvent).mock.calls)).not.toContain(
        secretPayloadMarker,
      )
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain(secretPayloadMarker)

      // BH218R-2: automatic status transition from connected_full -> connected_partial wrote null-actor audit with trigger
      expect(appendAuditEvent).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          action: 'noah_es.grant.refresh',
          actorUserId: null,
          details: expect.objectContaining({
            outcome: 'connected_partial',
            trigger: 'permissions_notice',
          }),
        }),
      )
    } finally {
      writeSpy.mockRestore()
      consoleError.mockRestore()
    }
  })

  it('BH218R-6: 403 on a connected_partial practice closes quietly as ignored/not_granted without tripping the forbidden breaker', async () => {
    const store = new MemoryNoahEsStore()
    store.orgs.push({ id: 4, slug: 'practice', name: 'Practice', type: AUD_CODE })
    const api: NoahEsApiClientPort = {
      appConnectionRequest: vi.fn(async () => ({
        appConnectionId: 'app-1',
        appPortalUrl: PORTAL,
      })),
      getCurrentDataAccess: vi.fn(async () => ({
        status: 200 as const,
        body: fullGrantBody({ '1': 'Denied' }),
      })),
      listPatients: vi.fn(async () => ({ kind: 'empty' as const })),
      openPatient: vi.fn(async () => true),
    }
    const service = new NoahEsConnectionService({
      store,
      cipher: passthroughCipher,
      api,
      config: {
        apiBaseUrl: BASE,
        apiHosts: ['api.qa.eu.noah-es.com'],
        portalHosts: ['portal.qa.eu.noah-es.com'],
      },
    })
    await service.start('practice', 1, TENANT_ID)
    await service.refresh('practice')

    const connection = (await store.findConnectionByOrgId(4))!
    const events = [1, 2, 3, 4, 5, 6].map((n) =>
      makeStoredEvent({
        id: String(n),
        connectionId: connection.id,
        notificationEventId: `partial-403-${n}`,
        href: `${BASE}/${TENANT_ID}/api/Patients/${PATIENT_GUID}/${SESSION_1}/action/act-${n}`,
        resourceId: `act-${n}`,
      }),
    )
    const db = createStatefulEventDb({ connection, events })
    const fetchEventResource = vi.fn(async () => ({ kind: 'forbidden' as const }))

    const result = await runNoahEsEventPass({
      dataSource: db.dataSource,
      holder: 'drain-test',
      connectionSlug: connection.slug,
      settings: passSettings,
      api: { fetchEventResource } as NoahEsEventReadClient,
      harvest: {
        persistPatient: vi.fn(),
        runCollapse: vi.fn(),
      } as unknown as NoahEsEventHarvestPort,
      connections: {
        readGrantForHarvest: (slug, trigger) =>
          service.readGrantForHarvest(
            slug,
            createNoahEsSystemGrantAudit(db.dataSource, trigger ?? 'event_drain'),
            { trigger: trigger ?? 'event_drain' },
          ),
        readSavedGrant: (slug) => service.readSavedGrant(slug),
      },
    })

    expect(result.outcome).toBe('succeeded')
    expect(
      events.every(
        (row) =>
          row.status === 'ignored' && row.outcome === 'not_granted' && row.lastError === null,
      ),
    ).toBe(true)
    // Only one grant re-read on 403 for the whole pass, not 6
    expect(api.getCurrentDataAccess).toHaveBeenCalledTimes(2)
  })

  it('AC6 (G1 + G2 + BH218R-1/2): disconnect (404 grant / 403 event) moves to Revoked, ignores queued events, stops fetches, writes null-actor audit, and skips catch-up enqueue', async () => {
    const store = new MemoryNoahEsStore()
    store.orgs.push({ id: 4, slug: 'practice', name: 'Practice', type: AUD_CODE })
    let disconnected = false
    const api: NoahEsApiClientPort = {
      appConnectionRequest: vi.fn(async () => ({
        appConnectionId: 'app-1',
        appPortalUrl: PORTAL,
      })),
      getCurrentDataAccess: vi.fn(async () =>
        disconnected
          ? { status: 404 as const, body: null }
          : { status: 200 as const, body: fullGrantBody() },
      ),
      listPatients: vi.fn(async () => ({ kind: 'empty' as const })),
      openPatient: vi.fn(async () => true),
    }
    const service = new NoahEsConnectionService({
      store,
      cipher: passthroughCipher,
      api,
      config: {
        apiBaseUrl: BASE,
        apiHosts: ['api.qa.eu.noah-es.com'],
        portalHosts: ['portal.qa.eu.noah-es.com'],
      },
    })
    await service.start('practice', 1, TENANT_ID)
    await service.refresh('practice')

    disconnected = true
    const connection = (await store.findConnectionByOrgId(4))!
    const events = [1, 2, 3].map((n) =>
      makeStoredEvent({
        id: String(n),
        connectionId: connection.id,
        notificationEventId: `disc-${n}`,
        href: `${BASE}/${TENANT_ID}/api/Patients/${PATIENT_GUID}/${SESSION_1}/action/disc-${n}`,
        resourceId: `disc-${n}`,
      }),
    )
    const db = createStatefulEventDb({ connection, events })
    const fetchEventResource = vi.fn(async () => ({ kind: 'forbidden' as const }))

    const result = await runNoahEsEventPass({
      dataSource: db.dataSource,
      holder: 'drain-test',
      connectionSlug: connection.slug,
      settings: passSettings,
      api: { fetchEventResource } as NoahEsEventReadClient,
      harvest: {
        persistPatient: vi.fn(),
        runCollapse: vi.fn(),
      } as unknown as NoahEsEventHarvestPort,
      connections: {
        readGrantForHarvest: (slug, trigger) =>
          service.readGrantForHarvest(
            slug,
            createNoahEsSystemGrantAudit(db.dataSource, trigger ?? 'event_drain'),
            { trigger: trigger ?? 'event_drain' },
          ),
        readSavedGrant: (slug) => service.readSavedGrant(slug),
      },
    })

    // First fetch hit 403 -> grant re-read returned 404 -> Revoked -> zero further fetches
    expect(result.outcome).toBe('succeeded')
    expect(connection.operatorStatus).toBe('revoked')
    expect(fetchEventResource).toHaveBeenCalledTimes(1)
    expect(
      events.every(
        (row) =>
          row.status === 'ignored' &&
          row.outcome === 'practice_not_connected' &&
          row.lastError === null,
      ),
    ).toBe(true)
    expect(appendAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'noah_es.grant.refresh',
        actorUserId: null,
        details: expect.objectContaining({
          outcome: 'revoked',
          trigger: 'event_drain_forbidden',
        }),
      }),
    )

    // Subsequent pass while already Revoked ignores newly queued events with ZERO fetches
    const laterEvent = makeStoredEvent({
      id: '4',
      connectionId: connection.id,
      notificationEventId: 'disc-4',
    })
    events.push(laterEvent)
    fetchEventResource.mockClear()
    const second = await runNoahEsEventPass({
      dataSource: db.dataSource,
      holder: 'drain-test',
      connectionSlug: connection.slug,
      settings: passSettings,
      api: { fetchEventResource } as NoahEsEventReadClient,
      harvest: {
        persistPatient: vi.fn(),
        runCollapse: vi.fn(),
      } as unknown as NoahEsEventHarvestPort,
      connections: {
        readGrantForHarvest: vi.fn(),
        readSavedGrant: (slug) => service.readSavedGrant(slug),
      },
    })
    expect(second.outcome).toBe('not_connected')
    expect(fetchEventResource).not.toHaveBeenCalled()
    expect(laterEvent).toMatchObject({
      status: 'ignored',
      outcome: 'practice_not_connected',
      lastError: null,
    })

    // Catch-up enqueueDueDrains filters to connected statuses only
    const savedWork: unknown[] = []
    const catchUpSql: string[] = []
    const catchUpDs = {
      query: async (sql: string) => {
        catchUpSql.push(sql)
        return []
      },
      getRepository: (entity: unknown) => {
        if (entity === ScheduledWorkItem) {
          return {
            findOne: async () => null,
            create: (row: unknown) => row,
            save: async (row: unknown) => {
              savedWork.push(row)
              return row
            },
          }
        }
        return undefined
      },
    } as unknown as DataSource
    await enqueueDueDrains(catchUpDs, new Date('2026-12-01T13:00:00.000Z'))
    expect(catchUpSql[0]).toContain("c.operator_status IN ('connected_full', 'connected_partial')")
    expect(savedWork).toHaveLength(0)
  })

  it('AC7 (G3): harvest stopped for not_connected settles as stopped (not failed)', async () => {
    const connection = Object.assign(new NoahEsConnection(), {
      id: 7,
      slug: 'conn-slug',
      orgId: 4,
      tenantId: TENANT_ID,
      apiBaseUrl: BASE,
      operatorStatus: 'connected_full' as NoahEsOperatorStatus,
    })
    const db = createStatefulEventDb({ connection, events: [] })
    const harvestService = new NoahEsHarvestService({
      dataSource: db.dataSource,
      connections: {
        readGrantForHarvest: vi.fn(async () => ({
          orgId: 4,
          apiBaseUrl: BASE,
          tenantId: TENANT_ID,
          connected: false,
          operatorStatus: 'revoked' as const,
          grantedDataTypeCodes: [],
        })),
      } as never,
      api: {} as never,
    })
    const run = Object.assign(new CdrIngestionRun(), {
      id: 'run-99',
      slug: 'run-99-slug',
      orgId: 4,
      sourceRef: 'noah-es-backfill',
      actorUserId: 1,
      status: 'running',
    })
    const lease = {
      holder: 'test',
      throwIfAborted: () => undefined,
      renew: async () => undefined,
      release: async () => undefined,
    }
    await (
      harvestService as unknown as {
        execute: (orgSlug: string, r: CdrIngestionRun, l: typeof lease) => Promise<void>
      }
    ).execute('practice', run, lease)

    expect(run.status).toBe('stopped')
    expect((run.errorsSummary as { noah_es?: { stopReason?: string } })?.noah_es?.stopReason).toBe(
      'not_connected',
    )
  })

  it('AC7 (G4): real getPlatformStatus assembly suppresses noah_es_failed and noah_es_event_backlog for revoked, denied, and pending_approval even with leftovers', async () => {
    const now = new Date('2026-12-01T15:00:00.000Z')
    const stalePendingAt = new Date(now.getTime() - 45 * 60_000)
    const orgs = [
      Object.assign(new Org(), { id: 1, slug: 'revoked-prac', type: AUD_CODE, createdAt: now }),
      Object.assign(new Org(), { id: 2, slug: 'denied-prac', type: AUD_CODE, createdAt: now }),
      Object.assign(new Org(), { id: 3, slug: 'pending-prac', type: AUD_CODE, createdAt: now }),
      Object.assign(new Org(), { id: 4, slug: 'connected-prac', type: AUD_CODE, createdAt: now }),
    ]
    const connections = [
      Object.assign(new NoahEsConnection(), {
        id: 101,
        orgId: 1,
        operatorStatus: 'revoked' as NoahEsOperatorStatus,
        lastFailureCode: 'client_credentials_rejected',
        readProbeJson: { list: 'failed', detail: 'failed' },
        eventSubscriptionState: 'failed',
        updatedAt: now,
      }),
      Object.assign(new NoahEsConnection(), {
        id: 102,
        orgId: 2,
        operatorStatus: 'denied' as NoahEsOperatorStatus,
        lastFailureCode: 'client_credentials_rejected',
        readProbeJson: { list: 'failed', detail: 'failed' },
        eventSubscriptionState: 'missing',
        updatedAt: now,
      }),
      Object.assign(new NoahEsConnection(), {
        id: 103,
        orgId: 3,
        operatorStatus: 'pending_approval' as NoahEsOperatorStatus,
        lastFailureCode: 'client_credentials_rejected',
        readProbeJson: { list: 'failed', detail: 'failed' },
        eventSubscriptionState: 'failed',
        updatedAt: now,
      }),
      Object.assign(new NoahEsConnection(), {
        id: 104,
        orgId: 4,
        operatorStatus: 'connected_full' as NoahEsOperatorStatus,
        lastFailureCode: null,
        readProbeJson: { list: 'ok', detail: 'ok' },
        eventSubscriptionState: 'failed',
        updatedAt: now,
      }),
    ]
    const pendingRaw = [
      { connectionId: 101, cnt: 5, oldestAt: stalePendingAt },
      { connectionId: 102, cnt: 3, oldestAt: stalePendingAt },
      { connectionId: 103, cnt: 2, oldestAt: stalePendingAt },
      { connectionId: 104, cnt: 4, oldestAt: stalePendingAt },
    ]
    const fakeDs = {
      query: async (sql: string) => {
        if (sql.includes('FROM scheduled_work_item')) {
          return [
            {
              pendingCount: 0,
              runningCount: 0,
              failedLast24hCount: 0,
              oldestPendingAt: null,
              latestFailedAt: null,
            },
          ]
        }
        if (sql.includes('FROM users') && sql.includes('is_admin')) {
          return orgs.map((o) => ({ orgId: o.id }))
        }
        return []
      },
      getRepository: (entity: unknown) => {
        if (entity === Org) return { find: async () => orgs }
        if (entity === NoahEsConnection) return { find: async () => connections }
        if (entity === NoahEsEvent) {
          const qb = {
            select: () => qb,
            addSelect: () => qb,
            where: () => qb,
            groupBy: () => qb,
            getRawMany: async () => pendingRaw,
          }
          return { createQueryBuilder: () => qb }
        }
        const emptyQb = {
          select: () => emptyQb,
          addSelect: () => emptyQb,
          where: () => emptyQb,
          andWhere: () => emptyQb,
          groupBy: () => emptyQb,
          orderBy: () => emptyQb,
          getRawMany: async () => [],
          getMany: async () => [],
        }
        return {
          find: async () => [],
          count: async () => 0,
          createQueryBuilder: () => emptyQb,
        }
      },
    } as unknown as DataSource

    const platformSettings = {
      getEffective: async () => ({
        suno: { autoSyncIntervalMinutes: 60 },
        cdrInbound: {
          missingTypeGraceHours: 24,
          inboxBacklogHours: 24,
          staleFileDays: 7,
          dropLookbackDays: 7,
        },
        noahEs: { eventBacklogAlarmSeconds: 900 },
      }),
      getAssistantMcp: async () => false,
      getAssistantMcpWrite: async () => false,
      getAssistantMcpOperator: async () => false,
      getFileFeedMissingTypeGraceHours: async () => 24,
    } as never

    const status = await getPlatformStatus({
      dataSource: fakeDs,
      platformSettings,
      dbProbe: async () => true,
      now: () => now,
    })

    const noahFindings = status.findings.filter(
      (f) => f.code === 'noah_es_failed' || f.code === 'noah_es_event_backlog',
    )
    expect(noahFindings.map((f) => `${f.code}:${f.orgSlug}`).sort()).toEqual([
      'noah_es_event_backlog:connected-prac',
      'noah_es_failed:connected-prac',
    ])
    expect(status.findings.some((f) => f.code === 'job_failed')).toBe(false)
    expect(status.findings.some((f) => f.code === 'background_work_failed')).toBe(false)
  })

  it('AC8: reconnect returns to connected_full, re-registers change notices, keeps old ignored rows ignored, and processes new notices', async () => {
    const store = new MemoryNoahEsStore()
    store.orgs.push({ id: 4, slug: 'practice', name: 'Practice', type: AUD_CODE })
    let portalState: 'full' | 'revoked' | 'reconnected_full' = 'full'
    const upsertEventSubscription = vi.fn(async () => ({
      subscriptionId: 'sub-2',
      endpointUrl: 'https://api.example/webhooks/noah-es/conn-slug',
    }))
    const deleteEventSubscription = vi.fn(async () => undefined)
    const api: NoahEsApiClientPort = {
      appConnectionRequest: vi.fn(async () => ({
        appConnectionId: 'app-2',
        appPortalUrl: PORTAL,
      })),
      getCurrentDataAccess: vi.fn(async () =>
        portalState === 'revoked'
          ? { status: 404 as const, body: null }
          : { status: 200 as const, body: fullGrantBody() },
      ),
      listPatients: vi.fn(async () => ({ kind: 'empty' as const })),
      openPatient: vi.fn(async () => true),
      upsertEventSubscription,
      deleteEventSubscription,
    }
    const audits: NoahEsAuditEvent[] = []
    const service = new NoahEsConnectionService({
      store,
      cipher: passthroughCipher,
      api,
      config: {
        apiBaseUrl: BASE,
        apiHosts: ['api.qa.eu.noah-es.com'],
        portalHosts: ['portal.qa.eu.noah-es.com'],
      },
    })

    await service.start('practice', 1, TENANT_ID)
    await service.refresh('practice', async (e) => {
      audits.push(e)
    })
    const connection = (await store.findConnectionByOrgId(4))!
    expect(connection.operatorStatus).toBe('connected_full')

    // Revoke in portal -> refresh transitions to Revoked and ignores queued events
    portalState = 'revoked'
    const oldEvent = makeStoredEvent({
      id: '1',
      connectionId: connection.id,
      notificationEventId: 'old-while-disconnected',
    })
    const events = [oldEvent]
    const db = createStatefulEventDb({ connection, events })
    store.onIgnorePendingEvents = (connectionId, outcome, now) => {
      for (const row of events) {
        const owned = row.status === 'running' && row.claimedBy != null && row.runId != null
        if (row.connectionId === connectionId && (row.status === 'pending' || owned)) {
          row.status = 'ignored'
          row.outcome = outcome
          row.lastError = null
          row.finishedAt = now
          row.claimedBy = null
          row.runId = null
        }
      }
    }
    const revoked = await service.refresh('practice')
    expect(revoked.operatorStatus).toBe('revoked')
    expect(oldEvent).toMatchObject({ status: 'ignored', outcome: 'practice_not_connected' })

    // Reconnect -> approve in portal -> refresh returns to connected_full
    const reconnecting = await service.update('practice', 1)
    expect(reconnecting.operatorStatus).toBe('pending_approval')

    portalState = 'reconnected_full'
    const reconnected = await service.refresh('practice')
    expect(reconnected.operatorStatus).toBe('connected_full')

    // New notice after reconnect is processed; old ignored row stays ignored
    const newEvent = makeStoredEvent({
      id: '2',
      connectionId: connection.id,
      notificationEventId: 'new-after-reconnect',
      href: `${BASE}/${TENANT_ID}/api/Patients/${PATIENT_GUID}/${SESSION_1}/action/${ACTION_2}`,
      resourceId: ACTION_2,
    })
    events.push(newEvent)
    const writeSpy = vi.spyOn(actionWrite, 'writeNoahEsAction').mockResolvedValue('measure')
    try {
      const fetchEventResource = vi.fn(async () => ({
        kind: 'ok' as const,
        body: { actionId: ACTION_2, dataTypeCode: 1 },
      }))
      const passResult = await runNoahEsEventPass({
        dataSource: db.dataSource,
        holder: 'drain-test',
        connectionSlug: connection.slug,
        settings: passSettings,
        api: { fetchEventResource } as NoahEsEventReadClient,
        harvest: {
          persistPatient: vi.fn(),
          runCollapse: vi.fn(),
        } as unknown as NoahEsEventHarvestPort,
        connections: {
          readGrantForHarvest: (slug, trigger) =>
            service.readGrantForHarvest(
              slug,
              createNoahEsSystemGrantAudit(db.dataSource, trigger ?? 'event_drain'),
              { trigger: trigger ?? 'event_drain' },
            ),
          readSavedGrant: (slug) => service.readSavedGrant(slug),
        },
      })
      expect(passResult.outcome).toBe('succeeded')
      expect(oldEvent).toMatchObject({ status: 'ignored', outcome: 'practice_not_connected' })
      expect(newEvent).toMatchObject({ status: 'succeeded', outcome: 'measure', lastError: null })
      expect(writeSpy).toHaveBeenCalledTimes(1)
    } finally {
      writeSpy.mockRestore()
    }
  })
})
