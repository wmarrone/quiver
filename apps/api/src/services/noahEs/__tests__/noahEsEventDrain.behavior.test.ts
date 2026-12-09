import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { CdrPatient } from '../../../entities/CdrPatient'
import { NoahEsConnection } from '../../../entities/NoahEsConnection'
import { NoahEsEvent } from '../../../entities/NoahEsEvent'
import { Org } from '../../../entities/Org'
import { NoahKbExportPatientResolver } from '../../../cdr/adapters/suno/noahKbExportPatientResolve'
import { appendAuditEvent } from '../../audit/AuditLogWriter'
import { isAcceptingNewIngest, registerInFlightIngest } from '../../cdr/ingestRunRegistry'
import {
  acquireOrgIngestLease,
  LostOrgIngestLeaseError,
  renewOrgIngestLease,
} from '../../cdr/orgIngestLease'
import {
  runNoahEsEventPass,
  type NoahEsEventHarvestPort,
  type NoahEsEventReadClient,
} from '../noahEsEventDrain'
import { normalizeEvent } from '../NoahEsWebhookService'
import * as patientLookup from '../noahEsEventPatientLookup'
import { emptyNoahEsHarvestCounts } from '../noahEsHarvestLoop'
import * as actionWrite from '../noahEsActionWrite'
import * as actionDeleted from '../noahEsActionDeleted'
import * as actionProject from '../../../cdr/adapters/noahEs/noahEsActionProject'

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
}))

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn(async () => undefined),
}))

const settings = {
  claimBatch: 25,
  collapseThreshold: 200,
  eventCap: 2,
  collapseCap: 1,
}

const base = 'https://api.qa.eu.noah-es.com'

function event(overrides: Partial<NoahEsEvent> = {}): NoahEsEvent {
  return Object.assign(new NoahEsEvent(), {
    id: '1',
    connectionId: 7,
    notificationEventId: 'n1',
    eventType: 'ActionUpdated',
    status: 'pending',
    attempt: 0,
    href: `${base}/tenant-a/api/Patients/p1/s1/action/a1`,
    resourceId: 'a1',
    correlationId: null,
    tenantId: 'tenant-a',
    ...overrides,
  })
}

function harness(events: NoahEsEvent[], options?: { patient?: CdrPatient | null }) {
  const updates: unknown[] = []
  const sql: Array<{ text: string; params: unknown[] }> = []
  let echoRows: unknown[] = []
  let claimed = false
  const accepting = { value: true }
  vi.mocked(isAcceptingNewIngest).mockImplementation(() => accepting.value)
  vi.mocked(acquireOrgIngestLease).mockResolvedValue({ ok: true } as never)
  const repos = new Map<unknown, Record<string, unknown>>()
  repos.set(NoahEsConnection, {
    findOne: async () =>
      Object.assign(new NoahEsConnection(), {
        id: 7,
        slug: 'conn-slug',
        orgId: 4,
        tenantId: 'tenant-a',
        apiBaseUrl: base,
        operatorStatus: 'connected_full',
      }),
  })
  repos.set(Org, {
    findOne: async () => Object.assign(new Org(), { id: 4, slug: 'practice' }),
  })
  repos.set(NoahEsEvent, {
    update: async (_where: unknown, patch: unknown) => {
      updates.push(patch)
    },
    find: async () => events,
  })
  repos.set(CdrIngestionRun, {
    create: (row: object) => Object.assign(new CdrIngestionRun(), { id: 'run-1', ...row }),
    save: async (row: CdrIngestionRun) => row,
    update: async () => undefined,
  })
  const patient =
    options != null && 'patient' in options
      ? options.patient
      : Object.assign(new CdrPatient(), { id: 1, orgId: 4, noahPatientGuid: 'p1' })
  repos.set(CdrPatient, {
    findOne: async () => patient ?? null,
  })
  type FakeDataSource = {
    getRepository: (entity: unknown) => Record<string, unknown> | undefined
    query: (text: string, params?: unknown[]) => Promise<unknown>
    transaction: (fn: (manager: FakeDataSource) => Promise<unknown>) => Promise<unknown>
    manager: { query: () => Promise<unknown[]> }
  }
  const dataSource: FakeDataSource = {
    getRepository: (entity) => repos.get(entity),
    query: async (text, params = []) => {
      sql.push({ text, params })
      if (text.includes('last_error')) {
        if (text.includes("status = 'pending'")) {
          updates.push({ status: 'pending', lastError: params[2] })
        } else {
          updates.push({ status: params[0], outcome: params[1], lastError: params[2] })
        }
      }
      if (text.includes('COUNT(*)')) return [{ n: claimed ? 0 : events.length }]
      if (text.includes('SELECT id FROM noah_es_event')) {
        if (claimed) return []
        claimed = true
        return events.map((row) => ({ id: row.id }))
      }
      if (text.includes('noah_es_write_echo')) return echoRows
      if (text.includes('MAX(id)')) return [{ maxId: events.at(-1)?.id ?? '0' }]
      return []
    },
    transaction: async (fn) => fn(dataSource),
    manager: { query: async () => [] },
  }
  const fetchEventResource = vi.fn(async () => ({
    kind: 'ok' as const,
    body: { actionId: 'a1', dataTypeCode: 1 },
  }))
  const readGrantForHarvest = vi.fn(async () => ({
    connected: true,
    operatorStatus: 'connected_full' as const,
    grantedDataTypeCodes: [1],
  }))
  const readSavedGrant = vi.fn(async () => ({
    connected: true,
    operatorStatus: 'connected_full' as const,
    grantedDataTypeCodes: [1],
  }))
  const openPatient = vi.fn(async () => {
    throw new Error('patient probe')
  })
  const persistPatient = vi.fn(async () => ({ kind: 'actions' as const, match: 'name' as const }))
  const runCollapse = vi.fn(async () => 'succeeded' as const)
  const api = { fetchEventResource } as NoahEsEventReadClient
  const harvest = { persistPatient, runCollapse } as NoahEsEventHarvestPort
  const connections = { readGrantForHarvest, readSavedGrant, openPatient }
  return {
    dataSource,
    updates,
    sql,
    fetchEventResource,
    readGrantForHarvest,
    readSavedGrant,
    openPatient,
    persistPatient,
    runCollapse,
    setEcho(rows: unknown[]) {
      echoRows = rows
    },
    accepting,
    run: () =>
      runNoahEsEventPass({
        dataSource: dataSource as unknown as DataSource,
        holder: 'work-queue-test',
        connectionSlug: 'conn-slug',
        settings,
        api,
        harvest,
        connections: connections as never,
      }),
  }
}

describe('NOAH ES event drain', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('does not start a pass while ingest is shutting down', async () => {
    const pass = harness([event()])
    pass.accepting.value = false
    const result = await pass.run()
    expect(result.outcome).toBe('shutting_down')
    expect(registerInFlightIngest).not.toHaveBeenCalled()
    expect(pass.fetchEventResource).not.toHaveBeenCalled()
  })

  it('returns claimed rows to pending with attempt + 1 when the process stops mid-pass', async () => {
    const pass = harness([event(), event({ id: '2', notificationEventId: 'n2' })])
    vi.mocked(isAcceptingNewIngest).mockReturnValueOnce(true).mockReturnValueOnce(false)
    await pass.run()
    const returned = pass.sql.find(
      (call) =>
        call.text.includes("status = 'pending'") && call.text.includes('attempt = attempt + ?'),
    )
    expect(returned?.params[0]).toBe(1)
    expect(pass.fetchEventResource).not.toHaveBeenCalled()
  })

  it('does not fetch a href on another host', async () => {
    const pass = harness([event({ href: 'https://evil.example/tenant/api/Patients/p1' })])
    await pass.run()
    expect(pass.fetchEventResource).not.toHaveBeenCalled()
    expect(pass.updates).toContainEqual(expect.objectContaining({ lastError: 'href_rejected' }))
  })

  it('ends the pass on a rejected token and leaves later rows pending without another attempt', async () => {
    const pass = harness([
      event(),
      event({
        id: '2',
        notificationEventId: 'n2',
        href: `${base}/tenant-a/api/Patients/p2/s2/action/a2`,
      }),
    ])
    pass.fetchEventResource.mockResolvedValueOnce({ kind: 'token_rejected' } as never)
    const result = await pass.run()
    expect(result.outcome).toBe('partial')
    expect(pass.fetchEventResource).toHaveBeenCalledTimes(1)
    const released = pass.sql.find(
      (call) => call.text.includes('claimed_by = ?') && call.text.includes("status = 'pending'"),
    )
    expect(released?.params[0]).toBe(0)
    expect(pass.updates.some((patch) => (patch as { status?: string }).status === 'failed')).toBe(
      false,
    )
  })

  it('ignores an unknown event type', async () => {
    const pass = harness([event({ eventType: 'WidgetCreated', href: null })])
    await pass.run()
    expect(pass.fetchEventResource).not.toHaveBeenCalled()
    expect(pass.updates).toContainEqual(
      expect.objectContaining({ status: 'ignored', outcome: 'ignored' }),
    )
  })

  it('refreshes the grant for AppPermissionsUpdated and does not open a patient', async () => {
    const pass = harness([
      event({ eventType: 'AppPermissionsUpdated', href: null, resourceId: null }),
    ])
    await pass.run()
    expect(pass.readGrantForHarvest).toHaveBeenCalledWith('practice', 'permissions_notice')
    expect(pass.openPatient).not.toHaveBeenCalled()
    expect(pass.fetchEventResource).not.toHaveBeenCalled()
    expect(appendAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'noah_es.event.grant_refresh' }),
    )
  })

  it('does not fetch a different tenant', async () => {
    const pass = harness([event({ tenantId: 'other-tenant' })])
    await pass.run()
    expect(pass.fetchEventResource).not.toHaveBeenCalled()
    expect(pass.updates).toContainEqual(expect.objectContaining({ lastError: 'tenant_mismatch' }))
  })

  it('leaves the row pending when the event lease is not acquired', async () => {
    const pass = harness([event()])
    vi.mocked(acquireOrgIngestLease).mockResolvedValue({ ok: false, reason: 'event-cap' } as never)
    const result = await pass.run()
    expect(result.outcome).toBe('event-cap')
    expect(pass.sql.some((call) => call.text.includes('FOR UPDATE'))).toBe(false)
    expect(pass.updates).toEqual([])
  })

  it('ignores a matching write echo and still fetches when none matches', async () => {
    const echoed = harness([
      event({
        eventType: 'PatientCreated',
        correlationId: 'echo-1',
        resourceId: 'p1',
        href: `${base}/tenant-a/api/Patients/p1`,
      }),
    ])
    echoed.setEcho([{ id: 1 }])
    await echoed.run()
    expect(echoed.fetchEventResource).not.toHaveBeenCalled()
    expect(echoed.updates).toContainEqual(
      expect.objectContaining({ status: 'ignored', outcome: 'self_echo' }),
    )
    const echoSql = echoed.sql.find((call) => call.text.includes('noah_es_write_echo'))
    expect(echoSql?.text).toContain('expires_at > ?')
    expect(echoSql?.params).toContain('echo-1')

    const fallback = harness([
      event({
        id: '3',
        eventType: 'PatientUpdated',
        correlationId: null,
        resourceId: 'p9',
        href: `${base}/tenant-a/api/Patients/p9`,
      }),
    ])
    await fallback.run()
    const patientSql = fallback.sql.find((call) => call.text.includes('patient_resource_id'))
    expect(patientSql?.text).toContain('expires_at > ?')
    expect(fallback.fetchEventResource).toHaveBeenCalledTimes(1)
  })

  it('fetches both events when the older one arrives second', async () => {
    const pass = harness([
      event({ id: '2', notificationEventId: 'newer' }),
      event({
        id: '1',
        notificationEventId: 'older',
        href: `${base}/tenant-a/api/Patients/p1/s1/action/a0`,
      }),
    ])
    await pass.run()
    expect(pass.fetchEventResource).toHaveBeenCalledTimes(2)
  })

  it('matches a chart through the targeted lookup and does not load the practice', async () => {
    const load = vi
      .spyOn(NoahKbExportPatientResolver, 'load')
      .mockRejectedValue(new Error('full index'))
    const targeted = vi
      .spyOn(patientLookup, 'loadNoahEsEventPatients')
      .mockResolvedValue(new NoahKbExportPatientResolver([]))
    const guid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    const pass = harness([
      event({
        eventType: 'PatientCreated',
        resourceId: guid,
        href: `${base}/tenant-a/api/Patients/${guid}`,
      }),
    ])
    pass.fetchEventResource.mockResolvedValue({
      kind: 'ok',
      body: {
        patientId: guid,
        firstName: 'Ada',
        lastName: 'Lovelace',
        birthDate: '1980-01-02',
      },
    } as never)
    await pass.run()
    expect(load).not.toHaveBeenCalled()
    expect(targeted).toHaveBeenCalledWith(
      expect.anything(),
      4,
      expect.objectContaining({ guid, dateOfBirth: '1980-01-02' }),
    )
    expect(pass.persistPatient).toHaveBeenCalled()
    load.mockRestore()
    targeted.mockRestore()
  })

  it('rejects a write-capable client at compile time', () => {
    const writeClient = {
      fetchEventResource: async () => ({ kind: 'ok' as const, body: {} }),
      appConnectionRequest: async () => undefined,
    }
    // @ts-expect-error a client that can POST to HIMSA is not a drain client
    const rejected: NoahEsEventReadClient = writeClient
    expect(rejected.fetchEventResource).toBeTypeOf('function')
  })

  it('throws if a handler reaches anything except the event GET and the grant read', async () => {
    const deny = () => {
      throw new Error('noah write')
    }
    const api = new Proxy(
      {
        fetchEventResource: vi.fn(async () => ({ kind: 'ok' as const, body: { patientId: 'p1' } })),
      },
      {
        get: (target, prop, receiver) =>
          prop in target ? Reflect.get(target, prop, receiver) : deny,
      },
    )
    const connections = new Proxy(
      {
        readGrantForHarvest: vi.fn(async () => ({
          connected: true,
          operatorStatus: 'connected_full' as const,
          grantedDataTypeCodes: [1],
        })),
        readSavedGrant: vi.fn(async () => ({
          connected: true,
          operatorStatus: 'connected_full' as const,
          grantedDataTypeCodes: [1],
        })),
      },
      {
        get: (target, prop, receiver) =>
          prop in target ? Reflect.get(target, prop, receiver) : deny,
      },
    )
    const harvest = new Proxy(
      {
        persistPatient: vi.fn(async () => ({ kind: 'actions' as const, match: 'guid' as const })),
        runCollapse: vi.fn(async () => 'succeeded' as const),
      },
      {
        get: (target, prop, receiver) =>
          prop in target ? Reflect.get(target, prop, receiver) : deny,
      },
    )
    const kinds = [
      event({ eventType: 'WidgetCreated', href: null }),
      event({ eventType: 'AppPermissionsUpdated', href: null, resourceId: null }),
      event({
        eventType: 'PatientCreated',
        resourceId: 'p1',
        href: `${base}/tenant-a/api/Patients/p1`,
      }),
    ]
    const pass = harness(kinds)
    const result = await runNoahEsEventPass({
      dataSource: pass.dataSource as unknown as DataSource,
      holder: 'work-queue-test',
      connectionSlug: 'conn-slug',
      settings,
      api: api as unknown as NoahEsEventReadClient,
      harvest: harvest as never,
      connections: connections as never,
    })
    expect(result.outcome).not.toBe('failed')
    expect(connections.readGrantForHarvest).toHaveBeenCalled()
  })

  it('rolls the capture back when projection throws', async () => {
    const projected = vi
      .spyOn(actionProject, 'projectNoahEsStoredAction')
      .mockImplementation(() => {
        throw new Error('project')
      })
    let committed = false
    const dataSource = {
      transaction: async (fn: (manager: unknown) => Promise<unknown>) => {
        const manager = {
          query: async () => ({ affectedRows: 1, insertId: 3 }),
          getRepository: () => ({ findOne: async () => null }),
        }
        const result = await fn(manager)
        committed = true
        return result
      },
    }
    const written = await actionWrite.writeNoahEsAction({
      dataSource: dataSource as unknown as DataSource,
      org: Object.assign(new Org(), { id: 4 }),
      run: Object.assign(new CdrIngestionRun(), { id: 'run-1' }),
      patient: Object.assign(new CdrPatient(), { id: 1, orgId: 4 }),
      actionId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      body: { actionId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' },
      counts: emptyNoahEsHarvestCounts(),
      sessionId: 's1',
      moveKbMeasure: false,
    })
    expect(written).toBe('failed')
    expect(committed).toBe(false)
    projected.mockRestore()
  })

  it('supersedes older NOAH ES captures when the payload is a repeat', async () => {
    const sql: string[] = []
    const dataSource = {
      transaction: async (fn: (manager: unknown) => Promise<unknown>) => {
        const manager = {
          query: async (text: string) => {
            sql.push(text)
            return { affectedRows: 2 }
          },
          getRepository: () => ({ findOne: async () => ({ id: 'cap-a' }) }),
        }
        return fn(manager)
      },
    }
    const written = await actionWrite.writeNoahEsAction({
      dataSource: dataSource as unknown as DataSource,
      org: Object.assign(new Org(), { id: 4 }),
      run: Object.assign(new CdrIngestionRun(), { id: 'run-1' }),
      patient: Object.assign(new CdrPatient(), { id: 1, orgId: 4 }),
      actionId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      body: { actionId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' },
      counts: emptyNoahEsHarvestCounts(),
      sessionId: 'S1',
      moveKbMeasure: false,
    })
    expect(written).toBe('capture_only')
    expect(sql.some((text) => text.includes('raw_payload = VALUES(raw_payload)'))).toBe(true)
    expect(sql.some((text) => text.includes('raw_payload = NULL'))).toBe(true)
  })

  it('returns claimed rows to pending without an attempt when the lease is lost', async () => {
    const pass = harness([event()])
    vi.mocked(renewOrgIngestLease).mockRejectedValueOnce(
      new LostOrgIngestLeaseError(4, 'work-queue-test'),
    )
    const result = await pass.run()
    expect(result.outcome).toBe('interrupted')
    const returned = pass.sql.find(
      (call) => call.text.includes("status = 'pending'") && call.text.includes('claimed_by = ?'),
    )
    expect(returned?.params[0]).toBe(0)
    expect(pass.updates.some((patch) => (patch as { status?: string }).status === 'failed')).toBe(
      false,
    )
  })

  it('does not fetch when TenantId is missing or the path names another tenant', async () => {
    const missing = harness([event({ tenantId: null })])
    await missing.run()
    expect(missing.fetchEventResource).not.toHaveBeenCalled()
    expect(missing.updates).toContainEqual(
      expect.objectContaining({ lastError: 'tenant_mismatch' }),
    )

    const other = harness([event({ href: `${base}/other-tenant/api/Patients/p1/s1/action/a1` })])
    await other.run()
    expect(other.fetchEventResource).not.toHaveBeenCalled()
    expect(other.updates).toContainEqual(expect.objectContaining({ lastError: 'href_rejected' }))
  })

  it('marks only the pending rows that existed when collapse started', async () => {
    const pass = harness([event({ id: '4' })])
    await runNoahEsEventPass({
      dataSource: pass.dataSource as unknown as DataSource,
      holder: 'work-queue-test',
      connectionSlug: 'conn-slug',
      settings: { ...settings, collapseThreshold: 1 },
      api: { fetchEventResource: pass.fetchEventResource },
      harvest: { persistPatient: pass.persistPatient, runCollapse: pass.runCollapse } as never,
      connections: {
        readGrantForHarvest: pass.readGrantForHarvest,
        readSavedGrant: pass.readSavedGrant,
      } as never,
    })
    const marked = pass.sql.find((call) => call.text.includes("status = 'collapsed'"))
    expect(marked?.text).toContain("status = 'pending'")
    expect(marked?.text).toContain('id <= ?')
    expect(marked?.text).not.toContain("status = 'running'")
    expect(marked?.params).toContain('4')
    expect(pass.runCollapse).toHaveBeenCalled()
    expect(pass.fetchEventResource).not.toHaveBeenCalled()
  })

  it('ignores an action event when an unexpired echo matches its patient', async () => {
    const pass = harness([
      event({
        eventType: 'ActionUpdated',
        correlationId: null,
        resourceId: 'action-guid',
        href: `${base}/tenant-a/api/Patients/Patient-1/s1/action/a1`,
      }),
    ])
    pass.setEcho([{ id: 1 }])
    await pass.run()
    const echoSql = pass.sql.find((call) => call.text.includes('patient_resource_id'))
    expect(echoSql?.params).toContain('patient-1')
    expect(echoSql?.params).not.toContain('action-guid')
    expect(pass.fetchEventResource).not.toHaveBeenCalled()
    expect(pass.updates).toContainEqual(
      expect.objectContaining({ status: 'ignored', outcome: 'self_echo' }),
    )
  })

  it('retries an action for an unknown patient when the chart fetch is retryable', async () => {
    const pass = harness([event()], { patient: null })
    pass.fetchEventResource
      .mockResolvedValueOnce({ kind: 'ok', body: { actionId: 'a1', dataTypeCode: 1 } } as never)
      .mockResolvedValueOnce({ kind: 'retryable', retryAfterMs: 2_000 } as never)
    await pass.run()
    expect(pass.updates).toContainEqual(
      expect.objectContaining({ status: 'pending', lastError: 'retryable' }),
    )
    expect(pass.updates.some((patch) => (patch as { status?: string }).status === 'failed')).toBe(
      false,
    )
  })

  it('retries the action when the chart projection fails and keeps a missing guid terminal', async () => {
    const guid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    const pass = harness([event()], { patient: null })
    pass.fetchEventResource
      .mockResolvedValueOnce({ kind: 'ok', body: { actionId: 'a1', dataTypeCode: 1 } } as never)
      .mockResolvedValueOnce({
        kind: 'ok',
        body: { patientId: guid, lastName: 'Lovelace' },
      } as never)
    pass.persistPatient.mockResolvedValue({ kind: 'failed' } as never)
    await pass.run()
    expect(pass.updates).toContainEqual(
      expect.objectContaining({ status: 'pending', lastError: 'project_failed' }),
    )
    expect(pass.updates).not.toContainEqual(
      expect.objectContaining({ lastError: 'patient_missing' }),
    )
  })

  it('ends the action as a terminal chart_refused failure instead of retrying a refused chart', async () => {
    const guid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    const pass = harness([event()], { patient: null })
    pass.fetchEventResource
      .mockResolvedValueOnce({ kind: 'ok', body: { actionId: 'a1', dataTypeCode: 1 } } as never)
      .mockResolvedValueOnce({ kind: 'ok', body: { patientId: guid } } as never)
    pass.persistPatient.mockResolvedValue({ kind: 'refused' } as never)
    await pass.run()
    expect(pass.updates).toContainEqual(
      expect.objectContaining({
        status: 'failed',
        outcome: 'chart_refused',
        lastError: 'chart_refused',
      }),
    )
    expect(pass.updates).not.toContainEqual(
      expect.objectContaining({ lastError: 'project_failed' }),
    )
  })

  it('finishes the action when the patient audit throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const write = vi.spyOn(actionWrite, 'writeNoahEsAction').mockResolvedValue('capture_only')
    vi.mocked(appendAuditEvent).mockImplementation(async (_dataSource, event) => {
      if (event.action === 'noah_es.action.write') throw new Error('audit down')
    })
    try {
      const pass = harness([event()])
      await pass.run()
      expect(write).toHaveBeenCalled()
      expect(appendAuditEvent).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          action: 'noah_es.action.write',
          resourceType: 'cdr_patient',
        }),
      )
      expect(pass.updates).toContainEqual(
        expect.objectContaining({ status: 'succeeded', outcome: 'capture_only', lastError: null }),
      )
      const auditFailureCall = error.mock.calls.find(
        (call) => call[0] === 'NOAH ES event audit failed',
      )
      expect(auditFailureCall).toBeDefined()
      const parsedFailure = JSON.parse(String(auditFailureCall?.[1])) as Record<string, unknown>
      expect(parsedFailure).toEqual({
        action: 'noah_es.action.write',
        resourceType: 'cdr_patient',
        resourceId: 1,
        actorOrgId: 4,
        outcome: 'capture_only',
        noahEsEventId: '1',
        requestId: expect.stringMatching(/^[0-9a-f]{16}$/),
        errorName: 'Error',
      })
    } finally {
      write.mockRestore()
      vi.mocked(appendAuditEvent).mockReset()
      vi.mocked(appendAuditEvent).mockResolvedValue(undefined)
      error.mockRestore()
    }
  })

  it('logs the structured failure record when a connection fetch audit throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.mocked(appendAuditEvent).mockImplementation(async (_dataSource, event) => {
      if (event.action === 'noah_es.event.fetch') throw new RangeError('db timeout')
    })
    try {
      const pass = harness([event()])
      await pass.run()
      const auditFailureCall = error.mock.calls.find(
        (call) => call[0] === 'NOAH ES event audit failed',
      )
      expect(auditFailureCall).toBeDefined()
      const parsedFailure = JSON.parse(String(auditFailureCall?.[1])) as Record<string, unknown>
      expect(parsedFailure).toEqual({
        action: 'noah_es.event.fetch',
        resourceType: 'noah_es_connection',
        resourceId: 7,
        actorOrgId: 4,
        outcome: 'action',
        noahEsEventId: '1',
        requestId: expect.stringMatching(/^[0-9a-f]{16}$/),
        errorName: 'RangeError',
      })
    } finally {
      vi.mocked(appendAuditEvent).mockReset()
      vi.mocked(appendAuditEvent).mockResolvedValue(undefined)
      error.mockRestore()
    }
  })

  it('audits the chart GET separately from the action GET', async () => {
    const pass = harness([event()], { patient: null })
    await pass.run()
    expect(pass.fetchEventResource).toHaveBeenCalledTimes(2)
    expect(appendAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'noah_es.event.fetch',
        details: expect.objectContaining({
          outcome: 'action',
          requestId: expect.stringMatching(/^[0-9a-f]{16}$/),
        }),
      }),
    )
    expect(appendAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'noah_es.event.fetch',
        details: expect.objectContaining({
          outcome: 'patient',
          requestId: expect.stringMatching(/^[0-9a-f]{16}$/),
        }),
      }),
    )
  })

  it('fetches a documented action notice at the Rel self href with dataFmt=500', async () => {
    const selfHref = `${base}/tenant-a/api/Patients/p1/s1/action/a1`
    const [notice] = normalizeEvent({
      TenantId: 'tenant-a',
      NotificationEventId: 'notice-action',
      CorrelationId: 'corr-action',
      NotificationEventSubscriptionId: 'sub-1',
      TransmissionDate: '2026-10-04T12:00:00.0000000Z',
      EventType: 'ActionUpdated',
      Event: {
        ResourceId: 'a1',
        EventDate: '2026-10-04T12:00:00.0000000Z',
        References: [
          { Rel: 'selfLegacyId', ResourceId: '1', Href: null },
          { Rel: 'self', ResourceId: 'a1', Href: selfHref },
        ],
      },
    })
    expect(notice?.href).toBe(selfHref)
    expect(notice?.resourceId).toBe('a1')
    const pass = harness([
      event({
        notificationEventId: notice?.notificationEventId,
        eventType: notice?.eventType,
        href: notice?.href,
        resourceId: notice?.resourceId,
        correlationId: notice?.correlationId,
        tenantId: notice?.tenantId,
      }),
    ])
    await pass.run()
    expect(pass.fetchEventResource).toHaveBeenCalledTimes(1)
    expect(pass.fetchEventResource).toHaveBeenCalledWith(`${selfHref}?dataFmt=500`)
  })

  it('upgrades an audiogram action webhook with legacy public data to dataFmt=502', async () => {
    const selfHref = `${base}/tenant-a/api/Patients/p1/s1/action/a1`
    const pass = harness([event({ href: selfHref })])
    const b64 = Buffer.from('<HIMSAAudiometricStandard Version="500"/>').toString('base64')
    const b64502 = Buffer.from('<HIMSAAudiometricStandard Version="502"/>').toString('base64')
    pass.fetchEventResource
      .mockResolvedValueOnce({
        kind: 'ok',
        body: { actionId: 'a1', dataTypeCode: 1, data: { legacyData: { base64EncodedData: b64 } } },
      } as never)
      .mockResolvedValueOnce({
        kind: 'ok',
        body: {
          actionId: 'a1',
          dataTypeCode: 1,
          data: { legacyData: { base64EncodedData: b64502 } },
        },
      } as never)
    await pass.run()
    expect(pass.fetchEventResource).toHaveBeenCalledTimes(2)
    expect(pass.fetchEventResource).toHaveBeenNthCalledWith(1, `${selfHref}?dataFmt=500`)
    expect(pass.fetchEventResource).toHaveBeenNthCalledWith(2, `${selfHref}?dataFmt=502`)
  })

  it('fetches one action URL once for every row in the group', async () => {
    const href = `${base}/tenant-a/api/Patients/p1/s1/action/a1`
    const pass = harness([
      event({ id: '1', notificationEventId: 'n1', href }),
      event({ id: '2', notificationEventId: 'n2', href }),
    ])
    await pass.run()
    expect(pass.fetchEventResource).toHaveBeenCalledTimes(1)
  })

  it('finishes PatientFieldRequirementsUpdated as ignored and does not fetch', async () => {
    const pass = harness([
      event({
        eventType: 'PatientFieldRequirementsUpdated',
        href: `${base}/tenant-a/api/Patients/p1`,
        resourceId: 'p1',
      }),
    ])
    await pass.run()
    expect(pass.fetchEventResource).not.toHaveBeenCalled()
    expect(pass.persistPatient).not.toHaveBeenCalled()
    expect(pass.updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ status: 'ignored', outcome: 'field_requirements_logged' }),
      ]),
    )
  })

  it('fails a merge closed when no survivor guid is stored and does not fetch', async () => {
    const pass = harness([
      event({
        eventType: 'PatientMerged',
        href: `${base}/tenant-a/api/Patients/p1`,
        resourceId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        mergeSurvivorGuid: null,
      }),
    ])
    await pass.run()
    expect(pass.fetchEventResource).not.toHaveBeenCalled()
    expect(pass.updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          status: 'failed',
          outcome: 'merge_parties_missing',
          lastError: null,
        }),
      ]),
    )
    expect(pass.sql.some((row) => row.text.includes('noah_es_guid_tombstone'))).toBe(false)
  })

  it('pins all patient-path projection outcomes (guid_missing, chart_refused, guid_reuse, ambiguous, matched)', async () => {
    const patientEvent = () =>
      event({
        eventType: 'PatientUpdated',
        href: `${base}/tenant-a/api/Patients/p1`,
        resourceId: 'p1',
      })
    const guid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

    const missingPass = harness([patientEvent()])
    missingPass.fetchEventResource.mockResolvedValueOnce({ kind: 'ok', body: {} } as never)
    const missingResult = await missingPass.run()
    expect(missingPass.updates).toContainEqual(
      expect.objectContaining({
        status: 'failed',
        outcome: 'guid_missing',
        lastError: 'guid_missing',
      }),
    )
    expect(missingResult.counts.failed).toBe(1)

    const refusedPass = harness([patientEvent()])
    refusedPass.fetchEventResource.mockResolvedValueOnce({
      kind: 'ok',
      body: { patientId: guid },
    } as never)
    refusedPass.persistPatient.mockResolvedValueOnce({ kind: 'refused' } as never)
    const refusedResult = await refusedPass.run()
    expect(refusedPass.updates).toContainEqual(
      expect.objectContaining({
        status: 'failed',
        outcome: 'chart_refused',
        lastError: 'chart_refused',
      }),
    )
    expect(refusedResult.counts.failed).toBe(1)

    const reusePass = harness([patientEvent()])
    reusePass.fetchEventResource.mockResolvedValueOnce({
      kind: 'ok',
      body: { patientId: guid },
    } as never)
    reusePass.persistPatient.mockResolvedValueOnce({ kind: 'guid_reuse' } as never)
    const reuseResult = await reusePass.run()
    expect(reusePass.updates).toContainEqual(
      expect.objectContaining({
        status: 'succeeded',
        outcome: 'guid_reuse',
        lastError: null,
      }),
    )
    expect(reuseResult.counts.succeeded).toBe(1)

    const ambiguousPass = harness([patientEvent()])
    ambiguousPass.fetchEventResource.mockResolvedValueOnce({
      kind: 'ok',
      body: { patientId: guid },
    } as never)
    ambiguousPass.persistPatient.mockResolvedValueOnce({ kind: 'ambiguous' } as never)
    const ambiguousResult = await ambiguousPass.run()
    expect(ambiguousPass.updates).toContainEqual(
      expect.objectContaining({
        status: 'failed',
        outcome: 'ambiguous',
        lastError: 'ambiguous',
      }),
    )
    expect(ambiguousResult.counts.ambiguous).toBe(1)

    const matchedPass = harness([patientEvent()])
    matchedPass.fetchEventResource.mockResolvedValueOnce({
      kind: 'ok',
      body: { patientId: guid },
    } as never)
    matchedPass.persistPatient.mockResolvedValueOnce({ kind: 'matched', match: 'guid' } as never)
    const matchedResult = await matchedPass.run()
    expect(matchedPass.updates).toContainEqual(
      expect.objectContaining({
        status: 'succeeded',
        outcome: 'guid',
        lastError: null,
      }),
    )
    expect(matchedResult.counts.guid).toBe(1)
  })

  it('pins lifecycle ignored and succeeded arms alongside merge_parties_missing', async () => {
    const ignoredPass = harness([
      event({
        eventType: 'PatientFieldRequirementsUpdated',
        href: `${base}/tenant-a/api/Patients/p1`,
        resourceId: 'p1',
      }),
    ])
    const ignoredResult = await ignoredPass.run()
    expect(ignoredPass.updates).toContainEqual(
      expect.objectContaining({
        status: 'ignored',
        outcome: 'field_requirements_logged',
        lastError: null,
      }),
    )
    expect(ignoredResult.counts.succeeded).toBe(1)

    const actionDeletedSpy = vi
      .spyOn(actionDeleted, 'handleNoahEsActionDeleted')
      .mockResolvedValueOnce('action_deleted_absent')
    try {
      const deletedPass = harness([
        event({
          eventType: 'ActionDeleted',
          href: `${base}/tenant-a/api/Patients/p1/s1/action/a1`,
          resourceId: 'a1',
        }),
      ])
      const deletedResult = await deletedPass.run()
      expect(deletedPass.updates).toContainEqual(
        expect.objectContaining({
          status: 'succeeded',
          outcome: 'action_deleted_absent',
          lastError: null,
        }),
      )
      expect(deletedResult.counts.succeeded).toBe(1)
    } finally {
      actionDeletedSpy.mockRestore()
    }
  })
})
