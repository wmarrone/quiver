import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import type { SunoClient } from '../../../cdr/adapters/suno/SunoClient'
import { CdrAppointmentType } from '../../../entities/CdrAppointmentType'
import { CdrEhrUser } from '../../../entities/CdrEhrUser'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { CdrInvoice } from '../../../entities/CdrInvoice'
import { CdrLineItem } from '../../../entities/CdrLineItem'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrVisit } from '../../../entities/CdrVisit'
import { Location } from '../../../entities/Location'
import { LocationEhrLink } from '../../../entities/LocationEhrLink'
import { Org } from '../../../entities/Org'
import { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import * as AuditLogWriter from '../../audit/AuditLogWriter'
import { emptyAudgBackfillCounts } from '../audgBackfillAccounting'
import * as appointmentHarvestWindows from '../appointmentHarvestWindows'
import { CdrHarvestService, type KindCounts } from '../CdrHarvestService'
import { resetIngestRunRegistryForTests } from '../ingestRunRegistry'
import * as noahClinicalHarvest from '../noahClinicalHarvest'
import { LostOrgIngestLeaseError, type AttendedIngestLease } from '../orgIngestLease'
import * as orgIngestLease from '../orgIngestLease'

const AUD = ORG_TYPE_BY_KEY.get('aud_practice')!.code

type Row = Record<string, unknown>

function createMemory() {
  const tables = new Map<string, Row[]>()
  let seq = 1

  function rows(name: string): Row[] {
    let list = tables.get(name)
    if (list == null) {
      list = []
      tables.set(name, list)
    }
    return list
  }

  function matches(row: Row, where?: Record<string, unknown>): boolean {
    if (where == null) return true
    return Object.entries(where).every(([key, value]) => {
      if (value instanceof Date) {
        const current = row[key]
        return current instanceof Date && current.getTime() === value.getTime()
      }
      if (value != null && typeof value === 'object') return row[key] == null
      return row[key] === value
    })
  }

  function repoFor(entity: { name?: string }) {
    const name = entity.name ?? 'Unknown'
    return {
      find: async (query?: { where?: Record<string, unknown> }) =>
        rows(name).filter((row) => matches(row, query?.where)),
      findOne: async (query?: { where?: Record<string, unknown> }) =>
        rows(name).find((row) => matches(row, query?.where)) ?? null,
      findOneBy: async (where?: Record<string, unknown>) =>
        rows(name).find((row) => matches(row, where)) ?? null,
      findOneByOrFail: async (where?: Record<string, unknown>) => {
        const row = rows(name).find((item) => matches(item, where))
        if (row == null) throw new Error(`${name} not found`)
        return row
      },
      create: (row: Row) => ({ ...row }),
      save: async (row: Row) => {
        if (row.id == null) row.id = seq++
        if (name === 'CdrIngestionRun' && row.slug == null) row.slug = `runslug${String(row.id)}`
        const list = rows(name)
        const index = list.findIndex((item) => item.id === row.id)
        if (index >= 0) list[index] = row
        else list.push(row)
        return row
      },
      update: async (criteria: Row | string | number, patch: Row) => {
        const where = typeof criteria === 'object' && criteria != null ? criteria : { id: criteria }
        let affected = 0
        for (const row of rows(name)) {
          if (matches(row, where)) {
            Object.assign(row, patch)
            affected += 1
          }
        }
        return { affected }
      },
      count: async () => rows(name).length,
      createQueryBuilder: () => {
        const qb = {
          innerJoinAndSelect: () => qb,
          where: () => qb,
          andWhere: () => qb,
          orderBy: () => qb,
          getMany: async () => [] as unknown[],
        }
        return qb
      },
    }
  }

  const manager = {
    getRepository: (entity: { name?: string }) => repoFor(entity),
    query: async () => ({ affected: 1, insertId: seq++ }),
  }
  const dataSource = {
    getRepository: (entity: { name?: string }) => repoFor(entity),
    transaction: async (work: (inner: typeof manager) => Promise<unknown>) => work(manager),
  }
  return { dataSource: dataSource as unknown as DataSource, rows, manager }
}

function emptyAsync() {
  return (async function* empty() {})()
}

function yieldRows(items: unknown[]) {
  return (async function* rows() {
    for (const item of items) yield item
  })()
}

function fakeClient(overrides: Partial<SunoClient> = {}): SunoClient {
  return {
    listClinics: () => emptyAsync(),
    listUsers: () => emptyAsync(),
    listTags: () => emptyAsync(),
    listManagedCarePlans: () => emptyAsync(),
    listReferralSources: () => emptyAsync(),
    listPatients: () => emptyAsync(),
    listInsurancePolicies: () => emptyAsync(),
    listDevices: () => emptyAsync(),
    listAppointments: () => emptyAsync(),
    listSaleItems: () => emptyAsync(),
    listAppointmentTypesForClinic: async () => [],
    ...overrides,
  } as SunoClient
}

const ORG = {
  id: 10,
  slug: 'clinic-slug',
  type: AUD,
  ehrSystem: 1,
  ehrPracticeId: '42',
  deactivatedAt: null,
} as Org

const RUN = {
  id: 'run-1',
  slug: 'runslug123456789012345678',
  orgId: 10,
  actorUserId: 5,
  startedAt: new Date('2026-06-06T12:00:00.000Z'),
  sourceRef: 'suno-incremental-sync',
  status: 'running',
} as CdrIngestionRun

const WATERMARKS = {
  incremental: {
    clinic: { updatedThrough: '2024-01-01T00:00:00.000Z' },
    ehr_user: { updatedThrough: '2024-01-01T00:00:00.000Z' },
    tag: { updatedThrough: '2024-01-01T00:00:00.000Z' },
    managed_care_plan: { updatedThrough: '2024-01-01T00:00:00.000Z' },
    referral_source: { updatedThrough: '2024-01-01T00:00:00.000Z' },
    patient: { updatedThrough: '2024-01-01T00:00:00.000Z' },
    patient_policy: { updatedThrough: '2024-01-01T00:00:00.000Z' },
    visit: { updatedThrough: '2024-01-01T00:00:00.000Z' },
    device: { updatedThrough: 'not-a-date' },
    line_item: { updatedThrough: '2024-01-01T00:00:00.000Z' },
  },
}

function connectionRow(overrides: Row = {}): Row {
  return {
    id: 9,
    orgId: 10,
    bearerTokenCiphertext: 'cipher',
    harvestState: WATERMARKS,
    patientCsvImportedAt: new Date('2024-01-01T00:00:00.000Z'),
    billingIdsRemappedAt: new Date('2024-01-02T00:00:00.000Z'),
    ...overrides,
  }
}

function makeService(
  dataSource: DataSource,
  createSunoClient?: (token: string) => SunoClient,
): CdrHarvestService {
  return new CdrHarvestService({
    dataSource,
    encryptedFields: { decrypt: async () => 'token' } as never,
    platformSettings: {
      getSunoClientOptions: async () => ({
        baseUrl: 'https://prod.suno.tech',
        maxRetries: 1,
        maxRateLimitRetries: 1,
        pageDelayMs: 0,
      }),
    } as never,
    createSunoClient,
  })
}

type Privates = {
  projectFactRow: (
    manager: DataSource['manager'],
    org: Org,
    run: CdrIngestionRun,
    kind: string,
    payload: unknown,
    captureId: string,
    wasNew: boolean,
  ) => Promise<string | boolean>
  createHarvestClient: (token: string) => Promise<SunoClient>
  executeHarvest: (
    org: Org,
    connection: Row,
    run: CdrIngestionRun,
    mode: 'incremental' | 'full',
    profile?: 'all' | 'metadata',
    onHeartbeat?: () => Promise<void>,
    feed?: { importPendingFeedFiles?: boolean; drainUntilEmpty?: boolean },
  ) => Promise<void>
  executeAppointmentBackfillBackground: (
    org: Org,
    connection: Row,
    run: CdrIngestionRun,
    fromMoment: Date,
    lease: { renew: () => Promise<void>; throwIfAborted: () => void },
  ) => Promise<void>
  executeClinicalMeasuresForPatientBackground: (
    org: Org,
    connection: Row,
    run: CdrIngestionRun,
    patient: Row,
    lease: { throwIfAborted: () => void },
  ) => Promise<void>
  executeClinicalMeasuresBackfillBackground: (
    org: Org,
    connection: Row,
    run: CdrIngestionRun,
    lease: { throwIfAborted: () => void },
    backfill: {
      dryRun: boolean
      operatorSlug: string | null
      markGoUrl: string | null
      commitSha: string | null
      environment: string
      uiConfirmed: boolean
    },
  ) => Promise<void>
  harvestKind: (
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    kind: string,
    counts: KindCounts,
    mode: 'incremental' | 'full',
    harvestState: unknown,
    heartbeat?: unknown,
    patientCsvImportedAt?: Date | null,
  ) => Promise<{ nestedPolicyFailedPatientEhrIds: string[] }>
  harvestDeviceKind: (
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    counts: KindCounts,
    mode: 'incremental' | 'full',
    harvestState: unknown,
  ) => Promise<{ skipped?: boolean }>
  harvestAppointmentTypeKind: (
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    counts: KindCounts,
  ) => Promise<void>
  harvestVisitIncremental: (
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    counts: KindCounts,
    updatedSince: Date,
  ) => Promise<{ error?: unknown; windows: Array<{ status: string }> }>
  harvestVisitKind: (
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    counts: KindCounts,
    mode: 'incremental' | 'full',
    harvestState: unknown,
  ) => Promise<{ error?: unknown }>
  harvestSaleItemKind: (
    org: Org,
    run: CdrIngestionRun,
    client: SunoClient,
    counts: KindCounts,
    mode: 'incremental' | 'full',
    harvestState: unknown,
  ) => Promise<{ error?: unknown; skipped?: boolean }>
  flushHarvestHeartbeat: (run: CdrIngestionRun, counts: KindCounts) => Promise<void>
  iteratorForKind: (client: SunoClient, kind: string) => AsyncIterable<unknown>
}

function priv(service: CdrHarvestService): Privates {
  return service as unknown as Privates
}

function emptyCounts(): KindCounts {
  const zero = () => ({ seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 })
  return {
    clinic: zero(),
    ehr_user: zero(),
    appointment_type: zero(),
    tag: zero(),
    managed_care_plan: zero(),
    referral_source: zero(),
    patient: zero(),
    patient_policy: zero(),
    visit: zero(),
    device: zero(),
    line_item: zero(),
    intake_submission: zero(),
    noah_clinical: zero(),
  }
}

const LEASE: AttendedIngestLease = {
  holder: 'test-holder',
  renew: async () => {},
  throwIfAborted: () => {},
  release: async () => {},
}

const BACKFILL = {
  dryRun: false,
  operatorSlug: 'operator',
  markGoUrl: 'https://github.com/arrow-audiology/quiver/pull/43',
  commitSha: 'a'.repeat(40),
  environment: 'test',
  uiConfirmed: false,
}

const PATIENT_STAT = {
  patientEhrId: '501',
  noahSessionsPatientEhrId: '501',
  responseBytes: 0,
  sessions: 0,
  actionsSeen: 0,
  actionsProjectable: 0,
  measuresWritten: 0,
  devicesEnriched: 0,
  skipped: 0,
  decodeFailures: 0,
  status: 'failed' as const,
  error: 'vendor down',
}

function seedOrg(memory: ReturnType<typeof createMemory>, opts?: { run?: boolean }) {
  memory.rows(Org.name).push({ ...ORG })
  if (opts?.run === true) memory.rows(CdrIngestionRun.name).push({ ...RUN })
  memory.rows(OrgEhrConnection.name).push(connectionRow())
}

beforeEach(() => {
  resetIngestRunRegistryForTests()
  vi.spyOn(AuditLogWriter, 'appendAuditEvent').mockResolvedValue(undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  resetIngestRunRegistryForTests()
})

describe('harvest entry paths', () => {
  it('rejects a harvest when the org or connection is not ready', async () => {
    const missingEhr = createMemory()
    missingEhr.rows(Org.name).push({ ...ORG, ehrPracticeId: null } as Row)
    const service = makeService(missingEhr.dataSource, () => fakeClient())
    await expect(service.runHarvest(10, 5, { leaseHeldByCaller: true })).rejects.toThrow(
      'Org missing ehr_system or ehr_practice_id',
    )
    await expect(service.runAppointmentBackfill(10, new Date(), 5)).rejects.toThrow(
      'Org missing ehr_system or ehr_practice_id',
    )
    await expect(service.runClinicalMeasuresForPatient(10, 7, 5)).rejects.toThrow(
      'Org missing ehr_system or ehr_practice_id',
    )
    await expect(service.runClinicalMeasuresBackfill(10, 5, { dryRun: true })).rejects.toThrow(
      'Org missing ehr_system or ehr_practice_id',
    )

    const missingConnection = createMemory()
    missingConnection.rows(Org.name).push({ ...ORG } as Row)
    missingConnection.rows(CdrPatient.name).push({ id: 7, orgId: 10, ehrId: '501', slug: 'pat' })
    const second = makeService(missingConnection.dataSource, () => fakeClient())
    await expect(second.runHarvest(10, 5, { awaitCompletion: true })).rejects.toThrow(
      'Org EHR connection not configured',
    )
    await expect(second.runClinicalMeasuresForPatient(10, 7, 5)).rejects.toThrow(
      'Org EHR connection not configured',
    )
  })

  it('runs a caller-held harvest and a metadata pass through to a succeeded run', async () => {
    const memory = createMemory()
    seedOrg(memory)
    memory
      .rows(LocationEhrLink.name)
      .push({ id: 3, orgId: 10, ehrSystem: 1, ehrId: '42', deactivatedAt: null })
    const client = fakeClient({
      listAppointmentTypesForClinic: async () => [{ id: 8, name: 'Eval', practice: { id: 42 } }],
    })
    const service = makeService(memory.dataSource, () => client)
    vi.spyOn(orgIngestLease, 'launchAttendedIngestWork').mockImplementation(async (opts) => {
      const run = await opts.createRun()
      await opts.work(run, LEASE)
      return run
    })

    const held = await service.runHarvest(10, 5, {
      leaseHeldByCaller: true,
      awaitCompletion: true,
      drainUntilEmpty: true,
      importPendingFeedFiles: true,
    })
    expect(held.runSlug).toContain('runslug')
    const runs = memory.rows(CdrIngestionRun.name)
    expect(runs.some((row) => row.status === 'succeeded')).toBe(true)

    const metadata = await priv(service).executeHarvest(
      ORG,
      connectionRow(),
      RUN,
      'incremental',
      'metadata',
    )
    expect(metadata).toBeUndefined()
    expect(memory.rows(CdrAppointmentType.name).some((row) => row.name === 'Eval')).toBe(true)
  })

  it('marks the run failed, interrupted, or metadata-failed without writing the connection', async () => {
    const memory = createMemory()
    seedOrg(memory, { run: true })
    const visitError = fakeClient({
      listAppointments: () => {
        throw new Error('appointments down')
      },
    })
    const service = makeService(memory.dataSource, () => visitError)
    await priv(service).executeHarvest(ORG, connectionRow(), RUN, 'incremental', 'all')
    const failed = memory.rows(CdrIngestionRun.name).find((row) => row.id === 'run-1')
    expect(failed?.status).toBe('failed')
    expect(memory.rows(OrgEhrConnection.name)[0]?.lastSyncStatus).toBe('failed')

    const metadataMemory = createMemory()
    seedOrg(metadataMemory, { run: true })
    const metadataService = makeService(metadataMemory.dataSource, () => fakeClient())
    ;(
      metadataService as unknown as { deps: { encryptedFields: { decrypt: () => Promise<never> } } }
    ).deps = {
      ...(metadataService as unknown as { deps: object }).deps,
      encryptedFields: { decrypt: async () => Promise.reject(new Error('token')) },
    }
    await priv(metadataService).executeHarvest(ORG, connectionRow(), RUN, 'incremental', 'metadata')
    expect(
      metadataMemory.rows(CdrIngestionRun.name).find((row) => row.id === 'run-1')?.status,
    ).toBe('failed')
    expect(metadataMemory.rows(OrgEhrConnection.name)[0]?.lastSyncStatus).toBeUndefined()

    const leaseMemory = createMemory()
    seedOrg(leaseMemory, { run: true })
    const leaseService = makeService(leaseMemory.dataSource, () => fakeClient())
    ;(
      leaseService as unknown as { deps: { encryptedFields: { decrypt: () => Promise<never> } } }
    ).deps = {
      ...(leaseService as unknown as { deps: object }).deps,
      encryptedFields: {
        decrypt: async () => Promise.reject(new LostOrgIngestLeaseError(10, 'holder')),
      },
    }
    await expect(
      priv(leaseService).executeHarvest(ORG, connectionRow(), RUN, 'incremental', 'metadata'),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
    expect(leaseMemory.rows(CdrIngestionRun.name).find((row) => row.id === 'run-1')?.status).toBe(
      'interrupted',
    )

    const fatalMemory = createMemory()
    seedOrg(fatalMemory, { run: true })
    const fatalService = makeService(fatalMemory.dataSource, () => fakeClient())
    ;(
      fatalService as unknown as { deps: { encryptedFields: { decrypt: () => Promise<never> } } }
    ).deps = {
      ...(fatalService as unknown as { deps: object }).deps,
      encryptedFields: { decrypt: async () => Promise.reject(new Error('token')) },
    }
    await priv(fatalService).executeHarvest(ORG, connectionRow(), RUN, 'incremental', 'all')
    const fatalRun = fatalMemory.rows(CdrIngestionRun.name).find((row) => row.id === 'run-1')
    expect(fatalRun?.status).toBe('failed')
    expect((fatalRun?.errorsSummary as { fatal?: string }).fatal).toBe('token')
    expect(fatalMemory.rows(OrgEhrConnection.name)[0]?.lastSyncStatus).toBe('failed')
  })

  it('backfills a short appointment window and records a vendor failure', async () => {
    const memory = createMemory()
    seedOrg(memory)
    memory.rows(CdrPatient.name).push({ id: 7, orgId: 10, ehrSystem: 1, ehrId: '501', slug: 'pat' })
    const fromMoment = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)
    const client = fakeClient({
      listAppointments: () =>
        yieldRows([
          {
            id: 77,
            updated_at: '2026-06-01T12:00:00.000Z',
            start_moment: '2026-06-01T15:00:00.000Z',
            practice: { id: 42 },
            patient: {
              id: 501,
              first_name: 'Ada',
              last_name: 'Lovelace',
              practice: { id: 42 },
              is_active: true,
              updated_at: '2026-06-01T12:00:00.000Z',
            },
            clinic: { id: 42, name: 'Main', is_active: true },
            staff_member: { id: 8, first_name: 'Sam', last_name: 'Lee' },
            type: { id: 3, name: 'Eval' },
          },
          { id: 78, practice: { id: 99 }, patient: { id: 501 } },
        ]),
    })
    const service = makeService(memory.dataSource, () => client)
    vi.spyOn(orgIngestLease, 'launchAttendedIngestWork').mockImplementation(async (opts) => {
      const run = await opts.createRun()
      await opts.work(run, LEASE)
      return run
    })
    const started = await service.runAppointmentBackfill(10, fromMoment, 5)
    expect(started.runSlug).toContain('runslug')
    expect(memory.rows(CdrVisit.name).length).toBe(1)
    expect(
      memory.rows(OrgEhrConnection.name).some((row) => row.lastSyncStatus === 'succeeded'),
    ).toBe(true)

    memory.rows(CdrIngestionRun.name).push({ ...RUN })
    const failing = fakeClient({
      listAppointments: () => {
        throw new Error('range down')
      },
    })
    await priv(makeService(memory.dataSource, () => failing)).executeAppointmentBackfillBackground(
      ORG,
      connectionRow(),
      RUN,
      fromMoment,
      LEASE,
    )
    expect(memory.rows(CdrIngestionRun.name).find((row) => row.id === 'run-1')?.status).toBe(
      'failed',
    )

    const lost = fakeClient({
      listAppointments: () => {
        throw new LostOrgIngestLeaseError(10, 'holder')
      },
    })
    await expect(
      priv(makeService(memory.dataSource, () => lost)).executeAppointmentBackfillBackground(
        ORG,
        connectionRow(),
        RUN,
        fromMoment,
        LEASE,
      ),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
  })

  it('syncs one patient and a clinical-measures backfill, including a lost lease', async () => {
    const memory = createMemory()
    seedOrg(memory)
    const patient = { id: 7, orgId: 10, ehrSystem: 1, ehrId: '501', slug: 'patient-slug' }
    memory.rows(CdrPatient.name).push(patient)
    const noah = vi.spyOn(noahClinicalHarvest, 'harvestNoahClinicalBatch').mockResolvedValue({
      stats: [],
      decodeFailures: 0,
      audg: emptyAudgBackfillCounts(),
    })
    const all = vi.spyOn(noahClinicalHarvest, 'harvestAllNoahClinicalPatients').mockResolvedValue({
      stats: [],
      nextState: { nextPatientId: null, fullPassCompletedAt: null },
      patientsProcessed: 0,
      batchCount: 1,
      decodeFailures: 0,
      audg: emptyAudgBackfillCounts(),
    })
    const service = makeService(memory.dataSource, () => fakeClient())
    vi.spyOn(orgIngestLease, 'launchAttendedIngestWork').mockImplementation(async (opts) => {
      const run = await opts.createRun()
      await opts.work(run, LEASE)
      return run
    })

    await expect(service.runClinicalMeasuresForPatient(10, 99, 5)).rejects.toThrow(
      'Patient not found',
    )
    memory.rows(CdrPatient.name).push({ id: 8, orgId: 10, ehrId: null, slug: 'blank' })
    await expect(service.runClinicalMeasuresForPatient(10, 8, 5)).rejects.toThrow(
      'Patient missing EHR id',
    )
    const synced = await service.runClinicalMeasuresForPatient(10, 7, 5)
    expect(synced.runSlug).toContain('runslug')
    expect(noah).toHaveBeenCalled()
    memory.rows(CdrIngestionRun.name).push({ ...RUN })

    await priv(service).executeClinicalMeasuresForPatientBackground(
      ORG,
      connectionRow(),
      RUN,
      patient,
      LEASE,
    )
    noah.mockImplementation(async (params) => {
      params.counts.written = 1
      params.counts.seen = 1
      return { stats: [PATIENT_STAT], decodeFailures: 1, audg: emptyAudgBackfillCounts() }
    })
    await priv(service).executeClinicalMeasuresForPatientBackground(
      ORG,
      connectionRow(),
      RUN,
      patient,
      LEASE,
    )
    expect(memory.rows(CdrIngestionRun.name).find((row) => row.id === 'run-1')?.status).toBe(
      'partial',
    )

    noah.mockRejectedValue(new Error('batch down'))
    await priv(service).executeClinicalMeasuresForPatientBackground(
      ORG,
      connectionRow(),
      RUN,
      patient,
      LEASE,
    )
    expect(memory.rows(CdrIngestionRun.name).find((row) => row.id === 'run-1')?.status).toBe(
      'failed',
    )
    noah.mockRejectedValue(new LostOrgIngestLeaseError(10, 'holder'))
    await expect(
      priv(service).executeClinicalMeasuresForPatientBackground(
        ORG,
        connectionRow(),
        RUN,
        patient,
        LEASE,
      ),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)

    await priv(service).executeClinicalMeasuresBackfillBackground(
      ORG,
      connectionRow(),
      RUN,
      LEASE,
      BACKFILL,
    )
    expect(all).toHaveBeenCalled()
    expect(
      memory.rows(OrgEhrConnection.name).some((row) => row.lastSyncStatus === 'succeeded'),
    ).toBe(true)

    all.mockImplementation(async (params) => {
      params.counts.written = 0
      params.counts.seen = 1
      return {
        stats: [PATIENT_STAT],
        nextState: { nextPatientId: null, fullPassCompletedAt: null },
        patientsProcessed: 1,
        batchCount: 1,
        decodeFailures: 1,
        audg: emptyAudgBackfillCounts(),
      }
    })
    await priv(service).executeClinicalMeasuresBackfillBackground(
      ORG,
      connectionRow(),
      RUN,
      LEASE,
      { ...BACKFILL, dryRun: true, markGoUrl: null },
    )
    expect(memory.rows(CdrIngestionRun.name).find((row) => row.id === 'run-1')?.status).toBe(
      'failed',
    )

    all.mockRejectedValue('backfill down')
    await priv(service).executeClinicalMeasuresBackfillBackground(
      ORG,
      connectionRow(),
      RUN,
      LEASE,
      BACKFILL,
    )
    all.mockRejectedValue(new LostOrgIngestLeaseError(10, 'holder'))
    await expect(
      priv(service).executeClinicalMeasuresBackfillBackground(ORG, connectionRow(), RUN, LEASE, {
        ...BACKFILL,
        dryRun: true,
      }),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
  })

  it('projects clinic, staff, catalog, policy, and visit rows, and skips rows that cannot be stored', async () => {
    const memory = createMemory()
    seedOrg(memory)
    const service = priv(makeService(memory.dataSource))
    const project = (kind: string, payload: unknown, wasNew = true) =>
      service.projectFactRow(memory.manager as never, ORG, RUN, kind, payload, 'cap-1', wasNew)

    expect(await project('clinic', { id: 42, name: 'Main', is_active: true })).toBe('created')
    expect(AuditLogWriter.appendAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'LOCATION_CREATED' }),
    )
    expect(await project('clinic', { id: 42, name: 'Main', is_active: false })).toBe('updated')
    expect(AuditLogWriter.appendAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'LOCATION_DEACTIVATED' }),
    )
    expect(await project('clinic', { id: 42, name: 'Main Again', is_active: true })).toBe('updated')
    await expect(project('clinic', 'not-a-clinic')).rejects.toThrow(
      'upsertHarvestLocation requires ehrId',
    )

    expect(await project('ehr_user', { id: 8, first_name: 'Sam', last_name: 'Lee' })).toBe(
      'created',
    )
    memory.rows(CdrEhrUser.name)[0]!.isProviderOverridden = true
    expect(
      await project('ehr_user', { id: 8, first_name: 'Sam', last_name: 'Lee', is_provider: true }),
    ).toBe('updated')

    expect(await project('appointment_type', { id: 3, name: 'Eval' })).toBe('created')
    const storedType = memory.rows(CdrAppointmentType.name)[0]!
    storedType.quiverAppointmentTypeKey = 'eval'
    storedType.payerChannel = 'private'
    expect(await project('appointment_type', { id: 3, name: 'Eval renamed' })).toBe('updated')
    expect(storedType.quiverAppointmentTypeKey).toBe('eval')
    expect(storedType.payerChannel).toBe('private')
    expect(await project('appointment_type', { id: 4 })).toBe(false)

    expect(await project('tag', { id: 1, name: 'VIP' })).toBe('created')
    expect(await project('tag', { id: 2, name: '' })).toBe(false)
    expect(await project('managed_care_plan', { id: 1, name: 'Plan' })).toBe('created')
    expect(await project('managed_care_plan', { id: 2 })).toBe(false)
    expect(await project('referral_source', { id: 1, name: 'Web' })).toBe('created')
    expect(await project('referral_source', { id: 2, name: ' ' })).toBe(false)

    expect(await project('patient_policy', { plan_name: 'Plan' })).toBe(false)
    expect(await project('patient_policy', { id: 10, plan_name: 'Plan' })).toBe(false)
    memory.rows(CdrPatient.name).push({ id: 7, orgId: 10, ehrSystem: 1, ehrId: '501' })
    expect(
      await project('patient_policy', {
        id: 10,
        plan_name: 'Plan',
        patient: { id: 501 },
        is_active: true,
      }),
    ).toBe('created')

    expect(await project('visit', {})).toBe(false)
    expect(await project('visit', { id: 70, updated_at: '2026-06-01T12:00:00.000Z' })).toBe(
      'skipped',
    )
    expect(
      await project('visit', {
        id: 71,
        updated_at: '2026-06-01T12:00:00.000Z',
        patient: { id: 404 },
      }),
    ).toBe('skipped')
    expect(
      await project('visit', {
        id: 77,
        updated_at: '2026-06-01T12:00:00.000Z',
        start_moment: '2026-06-01T15:00:00.000Z',
        patient: { id: 501 },
        clinic: { id: 77, name: 'Satellite' },
        staff_member: { id: 15, first_name: 'Sam', last_name: 'Lee' },
        type: { id: 30, name: 'Eval' },
      }),
    ).toBe('created')
    expect(
      await project('visit', {
        id: 77,
        updated_at: '2026-06-02T12:00:00.000Z',
        patient: { id: 501 },
      }),
    ).toBe('updated')

    expect(await project('device', { id: 1 })).toBe(false)
    expect(await project('line_item', { id: 1 })).toBe(false)
    expect(await project('noah_clinical', { id: 1 })).toBe(false)
    expect(await project('clinic', { id: 42, name: 'Main' }, false)).toBe('unchanged')
  })

  it('walks devices, appointment types, visits, and sale items, and skips rows the practice does not own', async () => {
    const memory = createMemory()
    seedOrg(memory)
    memory.rows(CdrPatient.name).push({ id: 7, orgId: 10, ehrSystem: 1, ehrId: '501' })
    memory.rows(Location.name).push({ id: 11, orgId: 10, timeZone: 'America/Chicago' })
    memory.rows(LocationEhrLink.name).push(
      {
        id: 1,
        orgId: 10,
        ehrSystem: 1,
        ehrId: '42',
        locationId: 11,
        deactivatedAt: null,
        isCdrPrimary: true,
      },
      { id: 2, orgId: 10, ehrSystem: 1, ehrId: '42', locationId: 11, deactivatedAt: null },
      { id: 3, orgId: 10, ehrSystem: 1, ehrId: '43', locationId: 11, deactivatedAt: null },
    )
    memory.rows(CdrInvoice.name).push({ id: 'inv-1', orgId: 10, ehrSystem: 1, ehrId: '6789' })
    const service = priv(makeService(memory.dataSource))
    const counts = emptyCounts()

    const catalog = await service.harvestKind(
      ORG,
      RUN,
      fakeClient({
        listClinics: () =>
          yieldRows([
            'nope',
            { id: 'abc', practice: { id: 99 } },
            { id: 42, name: 'Main', practice: { id: 42 } },
          ]),
      }),
      'clinic',
      counts,
      'incremental',
      WATERMARKS,
      undefined,
      new Date('2024-01-01T00:00:00.000Z'),
    )
    expect(catalog.nestedPolicyFailedPatientEhrIds).toEqual([])
    expect(counts.clinic.skipped).toBeGreaterThan(0)
    expect(counts.clinic.created + counts.clinic.updated).toBe(1)

    for (const [kind, list] of [
      ['ehr_user', { id: 8, first_name: 'Sam', last_name: 'Lee', practice: { id: 42 } }],
      ['tag', { id: 1, name: 'VIP', practice: {} }],
      ['managed_care_plan', { id: 1, name: 'Plan' }],
      ['referral_source', { id: 1, name: 'Web', practice: { id: 42 } }],
    ] as const) {
      const method =
        kind === 'ehr_user'
          ? 'listUsers'
          : kind === 'tag'
            ? 'listTags'
            : kind === 'managed_care_plan'
              ? 'listManagedCarePlans'
              : 'listReferralSources'
      await service.harvestKind(
        ORG,
        RUN,
        fakeClient({ [method]: () => yieldRows([list]) }),
        kind,
        counts,
        'incremental',
        WATERMARKS,
      )
    }
    expect(counts.ehr_user.created).toBe(1)
    expect(counts.tag.created).toBe(1)
    expect(counts.managed_care_plan.created).toBe(1)
    expect(counts.referral_source.created).toBe(1)

    const nested = await service.harvestKind(
      ORG,
      RUN,
      fakeClient({
        listPatients: () =>
          yieldRows([
            {
              id: 501,
              first_name: 'Ada',
              last_name: 'Lovelace',
              practice: { id: 42 },
              is_active: true,
              updated_at: '2026-06-01T12:00:00.000Z',
            },
          ]),
        listInsurancePolicies: () => {
          throw new Error('policies down')
        },
      }),
      'patient',
      counts,
      'incremental',
      {
        incremental: {
          patient: { updatedThrough: '2024-01-01T00:00:00.000Z' },
          patient_policy: { updatedThrough: '2024-01-01T00:00:00.000Z' },
        },
        pendingNestedPolicyPatientEhrIds: ['501'],
      },
      undefined,
      new Date('2024-01-01T00:00:00.000Z'),
    )
    expect(nested.nestedPolicyFailedPatientEhrIds).toContain('501')

    await service.harvestKind(
      ORG,
      RUN,
      fakeClient({
        listInsurancePolicies: () =>
          yieldRows([{ id: 4, practice: { id: 99 }, patient: { id: 501 } }]),
      }),
      'patient_policy',
      counts,
      'incremental',
      WATERMARKS,
    )
    expect(counts.patient_policy.skipped).toBeGreaterThan(0)

    await service.harvestKind(ORG, RUN, fakeClient(), 'line_item', counts, 'full', null)

    const devices = await service.harvestDeviceKind(
      ORG,
      RUN,
      fakeClient({
        listDevices: () =>
          yieldRows([
            { id: 1, practice: { id: 99 }, patient: { id: 501 } },
            { id: 2, practice: { id: 42 } },
            { id: 3, practice: { id: 42 }, patient: { id: 404 }, description: 'missing patient' },
            { id: 4, practice: { id: 42 }, patient: { id: 501 }, description: 'Aid' },
          ]),
      }),
      counts,
      'incremental',
      WATERMARKS,
    )
    expect(devices.skipped).toBeUndefined()
    expect(counts.device.skipped).toBe(3)
    expect(counts.device.created).toBe(1)

    await service.harvestAppointmentTypeKind(
      ORG,
      RUN,
      fakeClient({
        listAppointmentTypesForClinic: async (clinicId: string) =>
          clinicId === '42'
            ? [
                { id: 8, name: 'Eval', practice: { id: 42 } },
                { id: 9, name: 'Other', practice: { id: 99 } },
                { id: 10 },
              ]
            : [],
      }),
      counts,
    )
    expect(counts.appointment_type.created).toBe(1)
    expect(counts.appointment_type.skipped).toBeGreaterThan(0)

    const incremental = await service.harvestVisitIncremental(
      ORG,
      RUN,
      fakeClient({
        listAppointments: () =>
          yieldRows([
            { id: 90, practice: { id: 99 }, patient: { id: 501 } },
            { id: 91, practice: { id: 42 }, updated_at: '2026-06-01T12:00:00.000Z' },
            {
              id: 92,
              practice: { id: 42 },
              updated_at: '2026-06-01T12:00:00.000Z',
              start_moment: '2026-06-01T15:00:00.000Z',
              patient: { id: 501 },
            },
          ]),
      }),
      counts,
      new Date('2024-01-01T00:00:00.000Z'),
    )
    expect(incremental.windows[0]?.status).toBe('ok')
    expect(counts.visit.skipped).toBeGreaterThan(0)

    const failedVisit = await service.harvestVisitIncremental(
      ORG,
      RUN,
      fakeClient({
        listAppointments: () => {
          throw 'appointments down'
        },
      }),
      counts,
      new Date('2024-01-01T00:00:00.000Z'),
    )
    expect(failedVisit.error).toBe('appointments down')
    expect(failedVisit.windows[0]?.status).toBe('failed')

    const bootstrap = await service.harvestVisitKind(
      ORG,
      RUN,
      fakeClient(),
      counts,
      'incremental',
      { incremental: {} },
    )
    expect(bootstrap.error).toBeUndefined()

    vi.spyOn(appointmentHarvestWindows, 'computeAppointmentRangeWindows').mockReturnValue([
      {
        fromMoment: new Date('2024-01-01T00:00:00.000Z'),
        toMoment: new Date('2024-06-01T00:00:00.000Z'),
        phase: 'range',
      },
    ])
    const sales = await service.harvestSaleItemKind(
      ORG,
      RUN,
      fakeClient({
        listSaleItems: () =>
          yieldRows([
            { description: 'no id' },
            { id: 12, description: 'no sale' },
            {
              id: 13,
              sale: 6789,
              description: 'Service',
              quantity: '1.00',
              price: '10.00',
              total: '10.00',
              updated_at: '2026-06-01T12:00:00.000Z',
            },
          ]),
      }),
      counts,
      'incremental',
      WATERMARKS,
    )
    expect(sales.error).toBeUndefined()
    expect(counts.line_item.created).toBe(1)
    expect(counts.line_item.skipped).toBe(2)
    expect(memory.rows(CdrLineItem.name)).toHaveLength(1)

    const saleError = await service.harvestSaleItemKind(
      ORG,
      RUN,
      fakeClient({
        listSaleItems: () => {
          throw new Error('sales down')
        },
      }),
      counts,
      'incremental',
      WATERMARKS,
    )
    expect(saleError.error).toBeInstanceOf(Error)

    await service.flushHarvestHeartbeat(RUN, counts)
    const iterated = service.iteratorForKind(fakeClient(), 'noah_clinical')
    const collected: unknown[] = []
    for await (const row of iterated) collected.push(row)
    expect(collected).toEqual([])

    const bare = makeService(memory.dataSource)
    const built = await priv(bare).createHarvestClient('token')
    expect(built).toBeDefined()
  })

  it('fails the harvest when a sale-item window throws after visits succeed', async () => {
    const memory = createMemory()
    seedOrg(memory, { run: true })
    const service = makeService(memory.dataSource, () =>
      fakeClient({
        listSaleItems: () => {
          throw new Error('sales down')
        },
      }),
    )
    await priv(service).executeHarvest(ORG, connectionRow(), RUN, 'incremental', 'all')
    const failedRun = memory.rows(CdrIngestionRun.name).find((row) => row.id === 'run-1')
    expect(failedRun?.status).toBe('failed')
    const summary = failedRun?.errorsSummary as {
      kind_errors?: Array<{ kind: string; error: string }>
    }
    expect(summary.kind_errors?.[0]).toMatchObject({ kind: 'line_item', error: 'sales down' })
  })
})
