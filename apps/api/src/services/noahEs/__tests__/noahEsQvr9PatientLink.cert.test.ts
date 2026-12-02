import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { CdrPatient } from '../../../entities/CdrPatient'
import { NoahEsConnection } from '../../../entities/NoahEsConnection'
import { NoahEsEvent, type NoahEsEventStatus } from '../../../entities/NoahEsEvent'
import { Org } from '../../../entities/Org'
import { isAcceptingNewIngest } from '../../cdr/ingestRunRegistry'
import { acquireOrgIngestLease } from '../../cdr/orgIngestLease'
import { isActivePatient, isNoahLinkActive } from '../../cdr/activePatient'
import * as actionWrite from '../noahEsActionWrite'
import { runNoahEsEventPass, type NoahEsEventReadClient } from '../noahEsEventDrain'
import { resolveNoahEsActionPatient } from '../noahEsEventPatientLookup'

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

const guid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa90'
const survivorGuid = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb90'

function patient(overrides: Partial<CdrPatient> = {}): CdrPatient {
  return Object.assign(new CdrPatient(), {
    id: 11,
    orgId: 4,
    noahPatientGuid: guid,
    ehrSystem: 1,
    noahDeletedAt: null,
    noahMergedIntoPatientId: null,
    deactivatedAt: null,
    ...overrides,
  })
}

function lookup(input: {
  direct?: CdrPatient | null
  follow?: Array<{ kind: string; mergedIntoGuid: string | null }>
  survivorIds?: Array<{ id: number | string }>
  survivor?: CdrPatient | null
  linkTombs?: Array<{ kind: string }>
}) {
  const dataSource = {
    getRepository: () => ({
      findOne: async (query: { where: { noahPatientGuid?: string; id?: number } }) => {
        if (query.where.noahPatientGuid != null) return input.direct ?? null
        return input.survivor ?? null
      },
    }),
    query: async (sql: string) => {
      if (sql.includes('merged_into_guid')) return input.follow ?? []
      if (sql.includes('SELECT id')) return input.survivorIds ?? []
      if (sql.includes("kind IN ('deleted', 'merged')")) return input.linkTombs ?? []
      return []
    },
  }
  return resolveNoahEsActionPatient(dataSource as unknown as DataSource, 4, guid)
}

describe('isNoahLinkActive', () => {
  const live = {
    noahPatientGuid: guid,
    noahDeletedAt: null,
    noahMergedIntoPatientId: null,
  }

  it('rejects a Suno chart Noah has deleted even though the chart stays active', () => {
    const suno = {
      ehrSystem: 1,
      deactivatedAt: null,
      noahDeletedAt: new Date('2026-10-01T00:00:00.000Z'),
      noahMergedIntoPatientId: null,
    }
    expect(isActivePatient(suno)).toBe(true)
    expect(isNoahLinkActive({ ...live, noahDeletedAt: suno.noahDeletedAt }, false)).toBe(false)
    expect(isNoahLinkActive(live, true)).toBe(false)
    expect(isNoahLinkActive({ ...live, noahMergedIntoPatientId: 9 }, false)).toBe(false)
    expect(isNoahLinkActive({ ...live, noahPatientGuid: null }, false)).toBe(false)
    expect(isNoahLinkActive(live, false)).toBe(true)
  })
})

describe('resolveNoahEsActionPatient', () => {
  it('returns missing when the guid is empty or the row and the tomb are absent', async () => {
    const dataSource = {
      getRepository: () => ({ findOne: async () => null }),
      query: async () => [],
    }
    expect(
      (await resolveNoahEsActionPatient(dataSource as unknown as DataSource, 4, null)).status,
    ).toBe('missing')
    expect(
      (await resolveNoahEsActionPatient(dataSource as unknown as DataSource, 4, '  ')).status,
    ).toBe('missing')
    expect((await lookup({})).status).toBe('missing')
    expect((await lookup({ follow: [{ kind: 'deleted', mergedIntoGuid: null }] })).status).toBe(
      'missing',
    )
    expect((await lookup({ follow: [{ kind: 'merged', mergedIntoGuid: '  ' }] })).status).toBe(
      'missing',
    )
    expect(
      (
        await lookup({
          follow: [{ kind: 'merged', mergedIntoGuid: survivorGuid }],
          survivorIds: [],
        })
      ).status,
    ).toBe('missing')
    expect(
      (
        await lookup({
          follow: [{ kind: 'merged', mergedIntoGuid: survivorGuid }],
          survivorIds: [{ id: 22 }],
          survivor: null,
        })
      ).status,
    ).toBe('missing')
  })

  it('returns the direct patient only while the Noah link is live', async () => {
    const live = await lookup({ direct: patient() })
    expect(live.status).toBe('patient')
    if (live.status === 'patient') expect(live.patient.id).toBe(11)
    expect((await lookup({ direct: patient(), linkTombs: [{ kind: 'deleted' }] })).status).toBe(
      'patient_retired',
    )
    expect(
      (await lookup({ direct: patient({ noahDeletedAt: new Date('2026-10-01T00:00:00.000Z') }) }))
        .status,
    ).toBe('patient_retired')
  })

  it('returns patient_retired for a deactivated chart whose Noah link is live', async () => {
    const result = await lookup({
      direct: patient({ deactivatedAt: new Date('2026-10-02T00:00:00.000Z') }),
    })
    expect(result.status).toBe('patient_retired')
  })

  it('returns a live survivor and retires a survivor whose link is dead', async () => {
    const live = await lookup({
      follow: [{ kind: 'merged', mergedIntoGuid: survivorGuid }],
      survivorIds: [{ id: 22 }],
      survivor: patient({ id: 22, noahPatientGuid: survivorGuid }),
    })
    expect(live).toMatchObject({ status: 'patient', patient: { id: 22 } })
    const retired = await lookup({
      follow: [{ kind: 'merged', mergedIntoGuid: survivorGuid }],
      survivorIds: [{ id: 22 }],
      survivor: patient({ id: 22, noahPatientGuid: survivorGuid }),
      linkTombs: [{ kind: 'deleted' }],
    })
    expect(retired.status).toBe('patient_retired')
  })
})

describe('runNoahEsEventPass dead Noah link', () => {
  const base = 'https://api.qa.eu.noah-es.com'
  const chartGuid = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa91'

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('finishes failed patient_retired when the chart guid reuses a dead Noah link', async () => {
    const write = vi.spyOn(actionWrite, 'writeNoahEsAction').mockRejectedValue(new Error('write'))
    const event = Object.assign(new NoahEsEvent(), {
      id: '1',
      connectionId: 7,
      notificationEventId: 'evt-1',
      eventType: 'ActionCreated',
      status: 'pending' as NoahEsEventStatus,
      attempt: 0,
      availableAt: new Date(0),
      href: `${base}/tenant-a/api/Patients/p1/s1/action/a1`,
      resourceId: 'a1',
      correlationId: null,
      tenantId: 'tenant-a',
    })
    const retired = Object.assign(new CdrPatient(), {
      id: 11,
      orgId: 4,
      noahPatientGuid: chartGuid,
      ehrSystem: 1,
      noahDeletedAt: new Date('2026-10-01T00:00:00.000Z'),
      noahMergedIntoPatientId: null,
      deactivatedAt: null,
    })
    let claimed = false
    vi.mocked(isAcceptingNewIngest).mockReturnValue(true)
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
      update: async (
        _criteria: unknown,
        patch: { status?: NoahEsEventStatus; claimedBy?: string | null; runId?: string | null },
      ) => {
        if (event.status !== 'pending') return
        event.status = patch.status ?? 'running'
        event.claimedBy = patch.claimedBy ?? null
        event.runId = patch.runId ?? null
      },
      find: async () => (claimed ? [event] : []),
    })
    repos.set(CdrPatient, {
      findOne: async (query: { where?: { noahPatientGuid?: string } }) =>
        query.where?.noahPatientGuid === chartGuid ? retired : null,
    })
    repos.set(CdrIngestionRun, {
      create: (row: object) => Object.assign(new CdrIngestionRun(), { id: 'run-1', ...row }),
      save: async (row: CdrIngestionRun) => row,
      update: async () => undefined,
    })
    const dataSource = {
      getRepository: (entity: unknown) => repos.get(entity),
      query: async (text: string, params: unknown[] = []) => {
        if (text.includes('COUNT(*)')) return [{ n: event.status === 'pending' ? 1 : 0 }]
        if (text.includes('SELECT id FROM noah_es_event') && text.includes('FOR UPDATE')) {
          if (event.status !== 'pending') return []
          claimed = true
          return [{ id: event.id }]
        }
        if (text.includes('finished_at = ?')) {
          if (
            event.status === 'running' &&
            event.claimedBy === params[6] &&
            event.runId === params[7]
          ) {
            event.status = String(params[0]) as NoahEsEventStatus
            event.outcome = params[1] == null ? null : String(params[1])
            event.lastError = params[2] == null ? null : String(params[2])
          }
          return []
        }
        return []
      },
      transaction: async (fn: (manager: unknown) => Promise<unknown>) => fn(dataSource),
      manager: { query: async () => [] },
    }
    const fetchEventResource = vi.fn(async (url: string) => {
      if (url.includes('/action/')) {
        return { kind: 'ok' as const, body: { actionId: 'a1', dataTypeCode: 1 } }
      }
      return { kind: 'ok' as const, body: { patientId: chartGuid } }
    })
    const result = await runNoahEsEventPass({
      dataSource: dataSource as unknown as DataSource,
      holder: 'work-queue-test',
      connectionSlug: 'conn-slug',
      settings: { claimBatch: 25, collapseThreshold: 200, eventCap: 2, collapseCap: 1 },
      api: { fetchEventResource } as NoahEsEventReadClient,
      harvest: {
        persistPatient: vi.fn(async () => ({ kind: 'guid_reuse' as const })),
        runCollapse: vi.fn(),
      } as never,
      connections: {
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
      } as never,
    })
    expect(result.outcome).not.toBe('failed')
    expect(event.status).toBe('failed')
    expect(event.outcome).toBe('patient_retired')
    expect(event.lastError).toBe('patient_retired')
    expect(write).not.toHaveBeenCalled()
    write.mockRestore()
  })
})
