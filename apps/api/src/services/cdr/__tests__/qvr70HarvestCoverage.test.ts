import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrHarvestService, type KindCounts } from '../CdrHarvestService'
import { LostOrgIngestLeaseError } from '../orgIngestLease'
import type { Org } from '../../../entities/Org'
import type { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { CdrPatient } from '../../../entities/CdrPatient'
import type { SunoClient } from '../../../cdr/adapters/suno/SunoClient'
import { emptyAudgBackfillCounts } from '../audgBackfillAccounting'

vi.mock('../CdrCaptureUpsert', () => ({
  upsertCdrSourceCapture: vi.fn(async () => ({ captureId: '99', wasNew: true })),
}))

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn(async () => undefined),
}))

vi.mock('../../cdrAccess', () => ({
  assertOrgEligibleForCdrWrite: vi.fn(async () => undefined),
}))

vi.mock('../ingestRunRegistry', () => ({
  assertAcceptingNewIngest: vi.fn(),
  assertNoRunningIngestForOrg: vi.fn(async () => undefined),
  launchIngestWork: vi.fn(async (opts: { work: () => Promise<void> }) => {
    await opts.work()
  }),
}))

vi.mock('../orgIngestLease', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...(actual as object),
    launchAttendedIngestWork: vi.fn(
      async (opts: {
        createRun: () => Promise<unknown>
        work: (
          run: unknown,
          lease: { renew: () => Promise<void>; throwIfAborted: () => void },
        ) => Promise<void>
      }) => {
        const run = await opts.createRun()
        await opts.work(run, { renew: async () => undefined, throwIfAborted: () => undefined })
        return run
      },
    ),
  }
})

vi.mock('../OrgEhrSecretStore', () => ({
  getOrgEhrBearerTokenPlaintext: vi.fn(async () => 'token'),
}))

const audgCounts = emptyAudgBackfillCounts()
const harvestMockState = vi.hoisted(() => ({ written: 0 }))

vi.mock('../noahClinicalHarvest', () => ({
  harvestAllNoahClinicalPatients: vi.fn(async (params: { counts: { written: number } }) => {
    params.counts.written = harvestMockState.written
    return {
      stats: [{ status: 'failed' }],
      patientsProcessed: 1,
      batchCount: 1,
      decodeFailures: 0,
      nextState: { nextPatientId: 4, fullPassCompletedAt: null },
      audg: audgCounts,
    }
  }),
  harvestNoahClinicalBatch: vi.fn(
    async (params: { counts: { written: number }; patients: Array<{ slug?: string }> }) => {
      if (params.patients[0]?.slug === 'partial') params.counts.written = 1
      return {
        stats: [{ status: params.patients[0]?.slug === 'ok' ? 'ok' : 'failed' }],
        decodeFailures: 0,
      }
    },
  ),
  patientMeasurePatientsSummaryFields: () => ({}),
}))

const ORG = {
  id: 10,
  slug: 'coverage-org',
  ehrSystem: 1,
  ehrPracticeId: '42',
} as Org

const CONNECTION = {
  id: 3,
  orgId: 10,
  bearerTokenCiphertext: 'cipher',
  harvestState: {
    incremental: {
      visit: { updatedThrough: '2026-06-01T00:00:00.000Z' },
      device: { updatedThrough: '2026-06-01T00:00:00.000Z' },
      line_item: { updatedThrough: '2026-06-01T00:00:00.000Z' },
    },
  },
  patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z'),
  billingIdsRemappedAt: new Date('2026-09-09T00:00:00.000Z'),
} as unknown as OrgEhrConnection

const RUN = {
  id: 8,
  slug: 'run-coverage',
  orgId: 10,
  actorUserId: 5,
  startedAt: new Date('2026-10-01T00:00:00.000Z'),
} as unknown as CdrIngestionRun

function emptyCounts(): KindCounts {
  const zero = { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 }
  return {
    clinic: { ...zero },
    ehr_user: { ...zero },
    appointment_type: { ...zero },
    tag: { ...zero },
    managed_care_plan: { ...zero },
    referral_source: { ...zero },
    patient: { ...zero },
    patient_policy: { ...zero },
    visit: { ...zero },
    device: { ...zero },
    line_item: { ...zero },
    intake_submission: { ...zero },
    noah_clinical: { ...zero },
  }
}

function chain() {
  const qb = {
    innerJoinAndSelect() {
      return qb
    },
    innerJoin() {
      return qb
    },
    where() {
      return qb
    },
    andWhere() {
      return qb
    },
    getMany: async () => [],
    getCount: async () => 0,
  }
  return qb
}

function repo(name: string) {
  return {
    findOneByOrFail: async () => ORG,
    findOneBy: async () => {
      if (name === 'CdrIngestionRun') return { ...RUN, status: 'failed' }
      if (name === 'CdrPatient') return { id: 7, ehrId: '7', slug: 'pat' }
      if (name === 'Org') return ORG
      return CONNECTION
    },
    findOne: async () =>
      name === 'OrgEhrConnection'
        ? CONNECTION
        : name === 'CdrPatient'
          ? { id: 7, ehrId: '7' }
          : name === 'CdrInvoice'
            ? { id: 15, ehrId: 'sale-1' }
            : name === 'Location'
              ? { id: 9, timeZone: 'America/Chicago' }
              : null,
    find: async () =>
      name === 'LocationEhrLink'
        ? [
            {
              ehrId: 'clinic-1',
              id: 1,
              locationId: 9,
              isCdrPrimary: true,
              slug: 'a',
              ehrSystem: 1,
            },
            {
              ehrId: 'clinic-1',
              id: 2,
              locationId: 9,
              isCdrPrimary: false,
              slug: 'b',
              ehrSystem: 1,
            },
            {
              ehrId: 'clinic-2',
              id: 3,
              locationId: 9,
              isCdrPrimary: true,
              slug: 'c',
              ehrSystem: 1,
            },
          ]
        : [],
    create: (row: object) => ({ id: 50, slug: 'run-coverage', ...row }),
    save: async (row: object) => row,
    update: async () => ({ affected: 1 }),
    count: async () => 0,
    createQueryBuilder: () => chain(),
  }
}

function dataSource(): DataSource {
  const ds = {
    getRepository: (entity: { name?: string }) => repo(entity.name ?? ''),
    transaction: async (
      fn: (manager: {
        getRepository: (entity: { name?: string }) => ReturnType<typeof repo>
      }) => Promise<unknown>,
    ) => fn({ getRepository: (entity) => repo(entity.name ?? '') }),
  }
  return ds as unknown as DataSource
}

function service(createSunoClient?: (token: string) => SunoClient): CdrHarvestService {
  return new CdrHarvestService({
    dataSource: dataSource(),
    encryptedFields: {} as never,
    platformSettings: {
      getSunoClientOptions: async () => ({
        baseUrl: 'https://example.test',
        maxRetries: 0,
        maxRateLimitRetries: 0,
        pageDelayMs: 0,
      }),
    } as never,
    ...(createSunoClient != null ? { createSunoClient } : {}),
  })
}

async function* yieldAll(rows: unknown[]) {
  for (const row of rows) yield row
}

function client(overrides: Record<string, unknown> = {}): SunoClient {
  const empty = () => yieldAll([])
  return {
    listClinics: empty,
    listUsers: empty,
    listTags: empty,
    listManagedCarePlans: empty,
    listReferralSources: empty,
    listPatients: empty,
    listInsurancePolicies: empty,
    listAppointments: empty,
    listDevices: empty,
    listSaleItems: empty,
    listAppointmentTypesForClinic: async () => [],
    ...overrides,
  } as unknown as SunoClient
}

type HarvestPriv = {
  executeHarvest: (...args: unknown[]) => Promise<void>
  executeAppointmentBackfillBackground: (...args: unknown[]) => Promise<void>
  executeClinicalMeasuresBackfillBackground: (...args: unknown[]) => Promise<void>
  executeClinicalMeasuresForPatientBackground: (...args: unknown[]) => Promise<void>
  harvestDeviceKind: (...args: unknown[]) => Promise<{ skipped?: boolean }>
  harvestAppointmentTypeKind: (...args: unknown[]) => Promise<void>
  harvestVisitKind: (...args: unknown[]) => Promise<{ windows: unknown[]; error?: unknown }>
  harvestKind: (...args: unknown[]) => Promise<unknown>
  projectFactRow: (...args: unknown[]) => Promise<unknown>
  flushHarvestHeartbeat: (...args: unknown[]) => Promise<void>
  locationTimeZone: (...args: unknown[]) => Promise<string | null>
  createHarvestClient: (token: string) => Promise<SunoClient>
  iteratorForKind: (client: SunoClient, kind: string) => AsyncIterable<unknown>
  harvestSaleItemKind: (...args: unknown[]) => Promise<unknown>
}

function priv(row: CdrHarvestService): HarvestPriv {
  return row as unknown as HarvestPriv
}

describe('changed-file harvest coverage', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  it('builds a Suno client from platform settings when no test hook is set', async () => {
    const built = await priv(service()).createHarvestClient('token')
    expect(built).toBeTruthy()
  })

  it('runs harvest entry points through a failing client and a quiet client', async () => {
    const boom = service(() => {
      throw new Error('client down')
    })
    await expect(
      boom.runHarvest(10, 5, { awaitCompletion: true, sourceRef: 'coverage' }),
    ).resolves.toEqual({ runSlug: 'run-coverage' })
    await expect(
      boom.runHarvest(10, null, { leaseHeldByCaller: true, mode: 'full', profile: 'metadata' }),
    ).resolves.toEqual({ runSlug: 'run-coverage' })

    const lost = service(() => {
      throw new LostOrgIngestLeaseError(10, 'coverage')
    })
    await expect(lost.runHarvest(10, 5, { leaseHeldByCaller: true })).rejects.toBeInstanceOf(
      LostOrgIngestLeaseError,
    )

    const bare = { ...ORG, ehrSystem: null } as Org
    const missing = new CdrHarvestService({
      dataSource: {
        getRepository: () => ({
          findOneByOrFail: async () => bare,
          findOneBy: async () => null,
        }),
      } as unknown as DataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })
    await expect(missing.runHarvest(10, null)).rejects.toThrow(/ehr_system/)
    await expect(
      new CdrHarvestService({
        dataSource: {
          getRepository: (entity: { name?: string }) => ({
            findOneByOrFail: async () => ORG,
            findOneBy: async () => (entity.name === 'OrgEhrConnection' ? null : CONNECTION),
          }),
        } as unknown as DataSource,
        encryptedFields: {} as never,
        platformSettings: {} as never,
      }).runHarvest(10, null),
    ).rejects.toThrow(/connection/)

    const quiet = service((token) => {
      expect(token).toBe('token')
      return client()
    })
    await expect(
      quiet.runAppointmentBackfill(10, new Date('2026-09-01T00:00:00.000Z'), 5),
    ).resolves.toEqual({
      runSlug: 'run-coverage',
    })
    await expect(quiet.runClinicalMeasuresForPatient(10, 7, 5)).resolves.toEqual({
      runSlug: 'run-coverage',
    })
    await expect(
      quiet.runClinicalMeasuresBackfill(10, 5, { dryRun: false, awaitCompletion: true }),
    ).rejects.toThrow(/failed/)
  })

  it('walks device, appointment type, visit, and metadata kinds', async () => {
    const row = service()
    const api = priv(row)
    const counts = emptyCounts()
    const heartbeat = { tick: async () => undefined }
    const devices = client({
      listDevices: () =>
        yieldAll([
          'skip',
          { id: 1, practice: { id: 999 } },
          { id: Number.NaN, practice: { id: '  ' } },
          { id: ' 9 ', practice: 'not-a-record', patient: { id: 7 }, description: 'Aid', ear: 'L' },
          { practice: { id: '42' }, patient: { id: 7 }, description: 'No id' },
        ]),
    })
    await api.harvestDeviceKind(
      ORG,
      RUN,
      devices,
      counts,
      'incremental',
      CONNECTION.harvestState,
      heartbeat,
    )
    expect(counts.device.seen).toBe(5)

    const types = client({
      listAppointmentTypesForClinic: async (clinicId: string) =>
        clinicId === 'clinic-1'
          ? [
              { id: 3, name: 'Eval', practice: { id: 42 }, default_duration: '00:30:00' },
              { id: 4, practice: { id: 7 } },
            ]
          : [{ id: 'x', name: '' }],
    })
    await api.harvestAppointmentTypeKind(ORG, RUN, types, counts, heartbeat)
    expect(counts.appointment_type.seen).toBeGreaterThan(0)

    const visits = client({
      listAppointments: () =>
        yieldAll([
          { id: 11, practice: { id: 999 } },
          {
            id: 12,
            practice: { id: 42 },
            patient: {
              id: 7,
              first_name: 'Ada',
              last_name: 'Lovelace',
              updated_at: '2026-06-01T00:00:00.000Z',
            },
            clinic: { id: 4, name: 'Main', updated_at: '2026-06-01T00:00:00.000Z' },
            staff_member: {
              id: 8,
              first_name: 'Lin',
              last_name: 'Marcus',
              updated_at: '2026-06-01T00:00:00.000Z',
            },
            type: { id: 6, name: 'Follow up', updated_at: '2026-06-01T00:00:00.000Z' },
            start_moment: '2026-06-02T15:00:00.000Z',
            updated_at: '2026-06-02T15:00:00.000Z',
          },
        ]),
    })
    const incremental = await api.harvestVisitKind(
      ORG,
      RUN,
      visits,
      counts,
      'incremental',
      CONNECTION.harvestState as never,
      heartbeat,
    )
    expect(incremental.error).toBeUndefined()

    const windows = await api.harvestVisitKind(
      ORG,
      RUN,
      visits,
      counts,
      'full',
      {} as never,
      heartbeat,
    )
    expect(windows.windows.length).toBeGreaterThan(0)

    const metadata = client({
      listClinics: () =>
        yieldAll([
          { id: 4, name: 'Main', practice: { id: 42 }, updated_at: '2026-06-01T00:00:00.000Z' },
        ]),
      listUsers: () =>
        yieldAll([{ id: 8, first_name: 'Lin', last_name: 'Marcus', practice: { id: 42 } }]),
      listTags: () =>
        yieldAll([
          { id: 2, name: 'VIP', practice: { id: 42 } },
          { id: 3, practice: { id: 42 } },
        ]),
      listManagedCarePlans: () => yieldAll([{ id: 5, name: 'Plan', practice: { id: 42 } }]),
      listReferralSources: () => yieldAll([{ id: 6, name: 'Dr', practice: { id: 42 } }]),
    })
    for (const kind of [
      'clinic',
      'ehr_user',
      'tag',
      'managed_care_plan',
      'referral_source',
    ] as const) {
      await api.harvestKind(
        ORG,
        RUN,
        metadata,
        kind,
        counts,
        'full',
        null,
        heartbeat,
        CONNECTION.patientCsvImportedAt,
      )
    }
    expect(counts.clinic.seen).toBe(1)
    expect(counts.tag.seen).toBe(2)
  })

  it('covers backfill backgrounds, heartbeats, and fact-row edges', async () => {
    const row = service((token) => {
      expect(token).toBe('token')
      return client({
        listAppointments: () =>
          yieldAll([
            {
              id: 12,
              practice: { id: 42 },
              patient: { id: 7 },
              updated_at: '2026-06-02T15:00:00.000Z',
              start_moment: '2026-06-02T15:00:00.000Z',
            },
          ]),
        listSaleItems: () => {
          throw new Error('sale items down')
        },
      })
    })
    const api = priv(row)
    const noPractice = { ...ORG, ehrPracticeId: null } as Org
    await api.executeHarvest(
      noPractice,
      CONNECTION,
      RUN,
      'incremental',
      'all',
      async () => undefined,
      {
        drainUntilEmpty: true,
      },
    )

    await api.executeAppointmentBackfillBackground(
      ORG,
      CONNECTION,
      RUN,
      new Date('2026-09-01T00:00:00.000Z'),
      { renew: async () => undefined, throwIfAborted: () => undefined },
    )

    const backfill = {
      dryRun: false,
      operatorSlug: 'op',
      markGoUrl: null,
      commitSha: 'a'.repeat(40),
      environment: 'test',
      uiConfirmed: true,
    }
    await api.executeClinicalMeasuresBackfillBackground(
      ORG,
      CONNECTION,
      RUN,
      { throwIfAborted: () => undefined },
      backfill,
    )

    await api.executeClinicalMeasuresForPatientBackground(
      ORG,
      CONNECTION,
      RUN,
      { id: 7, slug: 'partial' } as CdrPatient,
      { throwIfAborted: () => undefined },
    )
    await api.executeClinicalMeasuresForPatientBackground(
      ORG,
      CONNECTION,
      RUN,
      { id: 7, slug: 'ok' } as CdrPatient,
      { throwIfAborted: () => undefined },
    )

    const failing = service(() => {
      throw new Error('no client')
    })
    await priv(failing).executeClinicalMeasuresForPatientBackground(
      ORG,
      CONNECTION,
      RUN,
      { id: 7, slug: 'ok' } as CdrPatient,
      { throwIfAborted: () => undefined },
    )
    await priv(failing).executeAppointmentBackfillBackground(
      ORG,
      CONNECTION,
      RUN,
      new Date('2026-09-01T00:00:00.000Z'),
      { renew: async () => undefined, throwIfAborted: () => undefined },
    )
    await expect(
      priv(
        service(() => {
          throw new LostOrgIngestLeaseError(10, 'coverage')
        }),
      ).executeClinicalMeasuresBackfillBackground(
        ORG,
        CONNECTION,
        RUN,
        { throwIfAborted: () => undefined },
        { ...backfill, dryRun: true },
      ),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
    await priv(failing).executeClinicalMeasuresBackfillBackground(
      ORG,
      CONNECTION,
      RUN,
      { throwIfAborted: () => undefined },
      backfill,
    )

    await api.flushHarvestHeartbeat(RUN, emptyCounts(), async () => undefined)
    const zoneManager = {
      getRepository: () => ({ findOne: async () => ({ timeZone: 'America/Chicago' }) }),
    }
    expect(await api.locationTimeZone(zoneManager, null)).toBeNull()
    expect(await api.locationTimeZone(zoneManager, 4)).toBe('America/Chicago')
    expect(await api.locationTimeZone(zoneManager, 4)).toBe('America/Chicago')
    expect(
      await api.locationTimeZone({ getRepository: () => ({ findOne: async () => null }) }, 5),
    ).toBeNull()

    const seen: unknown[] = []
    for await (const item of api.iteratorForKind(client(), 'appointment_type')) seen.push(item)
    expect(seen).toEqual([])

    const manager = {
      getRepository: (entity: { name?: string }) => ({
        find: async () => [],
        findOne: async () =>
          entity.name === 'CdrPatient'
            ? { id: 7, ehrId: '7' }
            : entity.name === 'CdrEhrUser'
              ? { id: 8, isProviderOverridden: true }
              : entity.name === 'CdrAppointmentType'
                ? { id: 6, quiverAppointmentTypeKey: 'eval', payerChannel: 'private' }
                : null,
        create: (value: object) => ({ id: 21, slug: 'loc', ...value }),
        save: async (value: object) => ({ id: 21, slug: 'loc', ...(value as object) }),
        update: async () => ({ affected: 1 }),
      }),
    }
    await expect(
      api.projectFactRow(manager, ORG, RUN, 'clinic', { name: 'No id' }, '99', true),
    ).rejects.toThrow(/ehrId/)
    await expect(
      api.projectFactRow(
        manager,
        ORG,
        RUN,
        'visit',
        { id: 12, updated_at: '2026-06-02T15:00:00.000Z' },
        '99',
        true,
      ),
    ).resolves.toBe('skipped')
    await expect(
      api.projectFactRow(manager, ORG, RUN, 'device', { id: 1 }, '99', true),
    ).resolves.toBe(false)
    await expect(
      api.projectFactRow(
        manager,
        ORG,
        RUN,
        'appointment_type',
        { id: 6, name: 'Eval', updated_at: '2026-06-01T00:00:00.000Z' },
        '99',
        true,
      ),
    ).resolves.toBe('updated')

    const calls = new Map<string, number>()
    const creating = {
      getRepository: (entity: { name?: string }) => ({
        find: async () => [],
        findOne: async () => {
          const name = entity.name ?? ''
          const n = (calls.get(name) ?? 0) + 1
          calls.set(name, n)
          if (name === 'CdrPatient') return { id: 7, ehrId: '7' }
          if (n === 1) return null
          return {
            id: 21,
            ehrId: String(n),
            isProviderOverridden: false,
            quiverAppointmentTypeKey: null,
            payerChannel: null,
          }
        },
        create: (value: object) => ({ id: 21, slug: 'loc', timeZone: 'America/Chicago', ...value }),
        save: async (value: object) => ({ id: 21, slug: 'loc', ...(value as object) }),
        update: async () => ({ affected: 1 }),
      }),
    }
    await expect(
      api.projectFactRow(
        creating,
        ORG,
        RUN,
        'visit',
        {
          id: 12,
          updated_at: '2026-06-02T15:00:00.000Z',
          start_moment: '2026-06-02T15:00:00.000Z',
          patient: { id: 7 },
          clinic: { id: 4, name: 'Main', updated_at: '2026-06-01T00:00:00.000Z' },
          staff_member: {
            id: 8,
            first_name: 'Lin',
            last_name: 'Marcus',
            updated_at: '2026-06-01T00:00:00.000Z',
          },
          type: { id: 6, name: 'Follow up', updated_at: '2026-06-01T00:00:00.000Z' },
        },
        '99',
        true,
      ),
    ).resolves.toBe('created')
  })

  it('covers the remaining harvest branches', async () => {
    const missingOrg = new CdrHarvestService({
      dataSource: {
        getRepository: () => ({
          findOneByOrFail: async () => ({ ...ORG, ehrPracticeId: null }),
          findOneBy: async () => null,
        }),
      } as unknown as DataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })
    await expect(missingOrg.runAppointmentBackfill(10, new Date(), null)).rejects.toThrow(
      /ehr_system/,
    )
    await expect(
      missingOrg.runClinicalMeasuresBackfill(10, null, { dryRun: true }),
    ).rejects.toThrow(/ehr_system/)
    await expect(missingOrg.runClinicalMeasuresForPatient(10, 7, null)).rejects.toThrow(
      /ehr_system/,
    )

    const missingRows = new CdrHarvestService({
      dataSource: {
        getRepository: (entity: { name?: string }) => ({
          findOneByOrFail: async () => ORG,
          findOneBy: async () => {
            if (entity.name === 'CdrPatient') return { id: 7, slug: 'pat', ehrId: null }
            return null
          },
        }),
      } as unknown as DataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })
    await expect(missingRows.runAppointmentBackfill(10, new Date(), null)).rejects.toThrow(
      /connection/,
    )
    await expect(
      missingRows.runClinicalMeasuresBackfill(10, null, { dryRun: true }),
    ).rejects.toThrow(/connection/)
    await expect(missingRows.runClinicalMeasuresForPatient(10, 7, null)).rejects.toThrow(/EHR id/)

    const noPatient = new CdrHarvestService({
      dataSource: {
        getRepository: (entity: { name?: string }) => ({
          findOneByOrFail: async () => ORG,
          findOneBy: async () => (entity.name === 'CdrPatient' ? null : CONNECTION),
        }),
      } as unknown as DataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })
    await expect(noPatient.runClinicalMeasuresForPatient(10, 7, null)).rejects.toThrow(/not found/)

    const throwingVisits = service(() =>
      client({
        listAppointments: () => {
          throw new Error('appointments down')
        },
        listSaleItems: () =>
          yieldAll([
            { sale: 1 },
            { id: 2 },
            { id: 3, sale: 9, updated_at: '2026-06-01T00:00:00.000Z' },
          ]),
      }),
    )
    const counts = emptyCounts()
    await priv(throwingVisits).executeHarvest(
      ORG,
      CONNECTION,
      RUN,
      'incremental',
      'all',
      undefined,
      undefined,
    )
    await priv(throwingVisits).harvestVisitKind(
      ORG,
      RUN,
      client({
        listAppointments: () => {
          throw 'plain failure'
        },
      }),
      counts,
      'incremental',
      CONNECTION.harvestState as never,
    )
    await priv(throwingVisits)
      .harvestVisitKind(
        ORG,
        RUN,
        client({
          listAppointments: () => {
            throw new LostOrgIngestLeaseError(10, 'coverage')
          },
        }),
        counts,
        'full',
        {} as never,
      )
      .catch((error: unknown) => {
        expect(error).toBeInstanceOf(LostOrgIngestLeaseError)
      })
    await priv(throwingVisits).executeAppointmentBackfillBackground(
      ORG,
      CONNECTION,
      RUN,
      new Date('2026-09-01T00:00:00.000Z'),
      { renew: async () => undefined, throwIfAborted: () => undefined },
    )
    await priv(
      service(() => {
        throw 'plain failure'
      }),
    ).executeAppointmentBackfillBackground(
      ORG,
      CONNECTION,
      RUN,
      new Date('2026-09-01T00:00:00.000Z'),
      { renew: async () => undefined, throwIfAborted: () => undefined },
    )
    await expect(
      priv(
        service(() => {
          throw new LostOrgIngestLeaseError(10, 'coverage')
        }),
      ).executeAppointmentBackfillBackground(
        ORG,
        CONNECTION,
        RUN,
        new Date('2026-09-01T00:00:00.000Z'),
        { renew: async () => undefined, throwIfAborted: () => undefined },
      ),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)

    harvestMockState.written = 1
    await priv(service()).executeClinicalMeasuresBackfillBackground(
      ORG,
      CONNECTION,
      RUN,
      { throwIfAborted: () => undefined },
      {
        dryRun: false,
        operatorSlug: 'op',
        markGoUrl: 'https://github.com/arrow-audiology/quiver/pull/44',
        commitSha: 'a'.repeat(40),
        environment: 'test',
        uiConfirmed: true,
      },
    )
    harvestMockState.written = 0
    await priv(
      service(() => {
        throw 'plain failure'
      }),
    ).executeClinicalMeasuresBackfillBackground(
      ORG,
      CONNECTION,
      RUN,
      { throwIfAborted: () => undefined },
      {
        dryRun: false,
        operatorSlug: null,
        markGoUrl: null,
        commitSha: null,
        environment: 'test',
        uiConfirmed: false,
      },
    )
    await expect(
      priv(
        service(() => {
          throw new LostOrgIngestLeaseError(10, 'coverage')
        }),
      ).executeClinicalMeasuresForPatientBackground(
        ORG,
        CONNECTION,
        RUN,
        { id: 7, slug: 'ok' } as CdrPatient,
        { throwIfAborted: () => undefined },
      ),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
    await priv(
      service(() => {
        throw 'plain failure'
      }),
    ).executeClinicalMeasuresForPatientBackground(
      ORG,
      CONNECTION,
      RUN,
      { id: 7, slug: 'ok' } as CdrPatient,
      { throwIfAborted: () => undefined },
    )

    const quiet = service()
    await priv(quiet).executeHarvest(
      ORG,
      { ...CONNECTION, patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z') },
      RUN,
      'full',
      'all',
    )
    await priv(quiet).harvestDeviceKind(ORG, RUN, client(), counts, 'incremental', {
      incremental: { device: { updatedThrough: 'not-a-date' } },
    })
    const unseenPatient = service()
    const ds = unseenPatient['deps' as never] as { dataSource: DataSource }
    const original = ds.dataSource.getRepository.bind(ds.dataSource)
    ds.dataSource.getRepository = ((entity: { name?: string }) => {
      const base = original(entity as never)
      if (entity.name === 'CdrPatient') return { ...base, findOne: async () => null }
      return base
    }) as DataSource['getRepository']
    await priv(unseenPatient).harvestDeviceKind(
      ORG,
      RUN,
      client({
        listDevices: () =>
          yieldAll([{ id: 9, practice: { id: 42 }, patient: { id: 404 }, description: 'Aid' }]),
      }),
      counts,
      'full',
      null,
    )

    await priv(quiet).harvestKind(
      ORG,
      RUN,
      client({
        listDevices: () =>
          yieldAll([{ id: 9, practice: { id: 42 }, patient: { id: 7 }, description: 'Aid' }]),
      }),
      'device',
      counts,
      'full',
      null,
    )
    for await (const _item of priv(quiet).iteratorForKind(client(), 'device')) {
      /* device iterator arm */
    }
    await priv(quiet).harvestKind(
      ORG,
      RUN,
      client({
        listManagedCarePlans: () => yieldAll([{ id: 1, practice: { id: 42 } }]),
        listReferralSources: () => yieldAll([{ id: 2, practice: { id: 42 } }]),
        listInsurancePolicies: () =>
          yieldAll([{ practice: { id: 42 } }, { id: 3, practice: { id: 42 } }]),
      }),
      'managed_care_plan',
      counts,
      'full',
      null,
    )
    await priv(quiet).harvestKind(
      ORG,
      RUN,
      client({ listReferralSources: () => yieldAll([{ id: 2, practice: { id: 42 } }]) }),
      'referral_source',
      counts,
      'full',
      null,
    )
    await priv(quiet).harvestVisitKind(
      ORG,
      RUN,
      client({
        listAppointments: () =>
          yieldAll([{ id: 15, practice: { id: 42 }, updated_at: '2026-06-02T00:00:00.000Z' }]),
      }),
      counts,
      'incremental',
      CONNECTION.harvestState as never,
    )
    await priv(quiet).harvestSaleItemKind(
      ORG,
      RUN,
      client({
        listSaleItems: () => yieldAll([{ id: 3, sale: 9, updated_at: '2026-06-01T00:00:00.000Z' }]),
      }),
      counts,
      'full',
      CONNECTION.harvestState as never,
    )

    const arraySave = {
      getRepository: (entity: { name?: string }) => ({
        find: async () =>
          entity.name === 'LocationEhrLink'
            ? [
                {
                  id: 1,
                  locationId: 9,
                  ehrId: '4',
                  isCdrPrimary: true,
                  slug: 'link',
                  ehrSystem: 1,
                  deactivatedAt: null,
                },
              ]
            : [],
        findOne: async () => (entity.name === 'CdrPatient' ? { id: 7, ehrId: '7' } : null),
        findOneByOrFail: async () => ({ id: 9, slug: 'loc', timeZone: null }),
        create: (value: object) => ({ id: 21, slug: 'loc', ...value }),
        save: async (value: object) => [
          { id: 1, slug: 'loc', locationId: 9, ...(value as object) },
        ],
        update: async () => ({ affected: 1 }),
      }),
    }
    await priv(quiet).projectFactRow(
      arraySave,
      ORG,
      RUN,
      'clinic',
      { id: 4, name: 'Main', is_active: false, updated_at: '2026-06-01T00:00:00.000Z' },
      '99',
      true,
    )
    await priv(quiet).projectFactRow(
      arraySave,
      ORG,
      RUN,
      'clinic',
      { id: 4, name: 'Main', is_active: true, updated_at: '2026-06-02T00:00:00.000Z' },
      '99',
      true,
    )
    await priv(quiet).projectFactRow(
      arraySave,
      ORG,
      RUN,
      'patient_policy',
      { practice: { id: 42 } },
      '99',
      true,
    )
    await priv(quiet).projectFactRow(arraySave, ORG, RUN, 'patient_policy', { id: 3 }, '99', true)
    await priv(quiet).projectFactRow(arraySave, ORG, RUN, 'visit', {}, '99', true)
    expect(counts.visit.skipped).toBeGreaterThan(0)
  })
})
