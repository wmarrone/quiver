import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { POLICY_LIST_SOURCE_PRACTICE_WIDE, type HarvestState } from '@quiver/types'
import { CdrHarvestService } from '../CdrHarvestService'
import { shouldClearPendingFileImport } from '../scheduledHarvestJob'
import { importPendingFeedFiles } from '../sunoFeed/importPendingFeedFiles'
import {
  FEED_IMPORT_DRAIN_BUDGET_MS,
  FEED_IMPORT_TICK_BUDGET_MS,
} from '../sunoFeed/feedImportConstants'
import { LostOrgIngestLeaseError } from '../orgIngestLease'
import type { Org } from '../../../entities/Org'
import type { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { getIncrementalUpdatedThrough } from '../harvestState'

const { mockImportAppliedRows, mockImportMaxSourceUpdatedAt, mockWalker } = vi.hoisted(() => ({
  mockImportAppliedRows: { n: 0 },
  mockImportMaxSourceUpdatedAt: { value: null as Date | null },
  mockWalker: { remaining: 0, budgetStopped: false, elapsedMs: 0 },
}))

vi.mock('../sunoFeed/importPendingFeedFiles', () => ({
  importPendingFeedFiles: vi.fn(
    async (opts: {
      connection: { patientCsvImportedAt?: Date | null }
      onPatientCsvGateOpened?: (max: Date | null) => void
    }) => {
      if (opts.connection.patientCsvImportedAt == null && mockImportAppliedRows.n >= 1) {
        opts.connection.patientCsvImportedAt = new Date('2026-09-09T12:00:00.000Z')
        opts.onPatientCsvGateOpened?.(mockImportMaxSourceUpdatedAt.value)
      }
      return {
        budgetStopped: mockWalker.budgetStopped,
        remainingCandidateCount: mockWalker.remaining,
        appliedThisPass: mockImportAppliedRows.n,
        walkerElapsedMs: mockWalker.elapsedMs,
      }
    },
  ),
}))

vi.mock('../CdrCaptureUpsert', () => ({
  upsertCdrSourceCapture: vi.fn().mockResolvedValue({ captureId: '99', wasNew: true }),
}))

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn().mockResolvedValue(undefined),
}))

const RUN_STARTED = new Date('2026-08-29T00:00:00.000Z')
const FILE_MAX = new Date('2026-08-20T18:00:00.000Z')
const OPEN_GATE = new Date('2026-09-08T00:00:00.000Z')

function spyClient(overrides: Record<string, unknown> = {}) {
  const empty = async function* () {}
  return {
    listClinics: vi.fn(empty),
    listUsers: vi.fn(empty),
    listStaff: vi.fn(empty),
    listTags: vi.fn(empty),
    listManagedCarePlans: vi.fn(empty),
    listReferralSources: vi.fn(empty),
    listPatients: vi.fn(empty),
    listInsurancePolicies: vi.fn(empty),
    listAppointments: vi.fn(empty),
    listDevices: vi.fn(empty),
    listSaleItems: vi.fn(empty),
    listAppointmentTypesForClinic: vi.fn(async () => []),
    ...overrides,
  }
}

function harvestDs(runUpdate = vi.fn()) {
  return {
    transaction: async (fn: (m: { getRepository: () => unknown }) => Promise<unknown>) =>
      fn({
        getRepository: () => ({
          update: runUpdate,
          find: vi.fn().mockResolvedValue([]),
          findOne: vi.fn().mockResolvedValue(null),
          findOneBy: vi.fn(),
          count: vi.fn().mockResolvedValue(0),
        }),
      }),
    getRepository: (entity: { name?: string }) => ({
      update: runUpdate,
      find: vi.fn().mockResolvedValue([]),
      findOne: vi.fn().mockResolvedValue(
        entity.name === 'OrgEhrConnection'
          ? { billingIdsRemappedAt: new Date('2026-09-09T00:00:00.000Z') }
          : null,
      ),
      findOneBy: vi.fn(),
      count: vi.fn().mockResolvedValue(0),
      createQueryBuilder: () => ({
        innerJoinAndSelect: function innerJoinAndSelect() {
          return this
        },
        innerJoin: function innerJoin() {
          return this
        },
        where: function where() {
          return this
        },
        andWhere: function andWhere() {
          return this
        },
        getMany: async () => [],
        getCount: async () => 0,
      }),
    }),
  } as unknown as DataSource
}

async function executeHarvest(
  service: CdrHarvestService,
  connection: Partial<OrgEhrConnection>,
  mode: 'incremental' | 'full',
  client: unknown,
  profile: 'all' | 'metadata' = 'all',
  feed?: { importPendingFeedFiles?: boolean; splitGet?: unknown; drainUntilEmpty?: boolean },
  appointmentType: 'ok' | 'lost-lease' = 'ok',
) {
  vi.spyOn(
    service as unknown as { resolveBearerToken: () => Promise<string> },
    'resolveBearerToken',
  ).mockResolvedValue('tok')
  vi.spyOn(
    service as unknown as { createHarvestClient: () => Promise<unknown> },
    'createHarvestClient',
  ).mockResolvedValue(client)
  const appointmentSpy = vi.spyOn(
    service as unknown as { harvestAppointmentTypeKind: () => Promise<void> },
    'harvestAppointmentTypeKind',
  )
  if (appointmentType === 'lost-lease') {
    appointmentSpy.mockRejectedValue(new LostOrgIngestLeaseError(10, 'holder'))
  } else {
    appointmentSpy.mockResolvedValue(undefined)
  }

  await (
    service as unknown as { executeHarvest: (...args: unknown[]) => Promise<void> }
  ).executeHarvest(
    { id: 10, ehrSystem: 1, ehrPracticeId: '42' } as Org,
    { id: 3, harvestState: null, ...connection } as OrgEhrConnection,
    { id: '1', actorUserId: 5, startedAt: RUN_STARTED } as CdrIngestionRun,
    mode,
    profile,
    undefined,
    feed,
  )
}

function kindsSucceededFrom(runUpdate: ReturnType<typeof vi.fn>): string[] {
  const summary = runUpdate.mock.calls
    .map((c) => c[1] as { errorsSummary?: { kinds_succeeded?: string[] } })
    .find((patch) => patch.errorsSummary != null)?.errorsSummary
  return summary?.kinds_succeeded ?? []
}

function persistedHarvestState(runUpdate: ReturnType<typeof vi.fn>): HarvestState | undefined {
  return runUpdate.mock.calls
    .map((c) => c[1] as { harvestState?: HarvestState })
    .find((patch) => patch.harvestState != null)?.harvestState
}

describe('Phase 7 harvest skip and dual-write watermark init', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockImportAppliedRows.n = 0
    mockImportMaxSourceUpdatedAt.value = null
    mockWalker.remaining = 0
    mockWalker.budgetStopped = false
    mockWalker.elapsedMs = 0
  })

  it('incremental + null dual-write watermarks does not call unscoped patient/visit/sale-item lists', async () => {
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(service, { patientCsvImportedAt: null, harvestState: null }, 'incremental', client)

    expect(client.listPatients).not.toHaveBeenCalled()
    expect(client.listAppointments).not.toHaveBeenCalled()
    expect(client.listSaleItems).not.toHaveBeenCalled()
    expect(client.listInsurancePolicies).not.toHaveBeenCalled()
    expect(client.listDevices).not.toHaveBeenCalled()
    expect(client.listTags).toHaveBeenCalled()
    const succeeded = kindsSucceededFrom(runUpdate)
    expect(succeeded).not.toContain('patient')
    expect(succeeded).not.toContain('visit')
    expect(succeeded).not.toContain('line_item')
    expect(succeeded).not.toContain('patient_policy')
    expect(succeeded).not.toContain('device')
    const state = persistedHarvestState(runUpdate)
    expect(getIncrementalUpdatedThrough(state, 'patient')).toBeNull()
    expect(getIncrementalUpdatedThrough(state, 'visit')).toBeNull()
    expect(getIncrementalUpdatedThrough(state, 'line_item')).toBeNull()
  })

  it('same tick: feed import opens the gate, then init, then patient kind sees a watermark', async () => {
    mockImportAppliedRows.n = 1
    mockImportMaxSourceUpdatedAt.value = FILE_MAX
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(
      service,
      { patientCsvImportedAt: null, harvestState: null },
      'incremental',
      client,
      'all',
      { importPendingFeedFiles: true, splitGet: {} },
    )

    expect(client.listPatients).toHaveBeenCalledWith({ updatedSince: FILE_MAX })
    expect(client.listAppointments).toHaveBeenCalled()
    const succeeded = kindsSucceededFrom(runUpdate)
    expect(succeeded).toContain('patient')
  })

  it('already-gated + null watermarks fills with run.startedAt', async () => {
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(
      service,
      { patientCsvImportedAt: OPEN_GATE, harvestState: null },
      'incremental',
      client,
    )

    expect(client.listPatients).toHaveBeenCalledWith({ updatedSince: RUN_STARTED })
  })

  it('hydrate metadata does not stamp dual-write watermarks', async () => {
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(
      service,
      { patientCsvImportedAt: OPEN_GATE, harvestState: null },
      'incremental',
      client,
      'metadata',
    )

    expect(client.listPatients).not.toHaveBeenCalled()
    const state = persistedHarvestState(runUpdate)
    expect(getIncrementalUpdatedThrough(state, 'patient')).toBeNull()
    expect(getIncrementalUpdatedThrough(state, 'visit')).toBeNull()
    expect(getIncrementalUpdatedThrough(state, 'line_item')).toBeNull()
  })

  it('HTTP-first ungated non-null patient/visit watermarks still harvest those kinds; policy/device/sale-item skip; no nest', async () => {
    const runUpdate = vi.fn()
    const listInsurancePolicies = vi.fn(async function* () {})
    const client = spyClient({ listInsurancePolicies })
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(
      service,
      {
        patientCsvImportedAt: null,
        harvestState: {
          policyListSource: POLICY_LIST_SOURCE_PRACTICE_WIDE,
          incremental: {
            patient: { updatedThrough: '2026-08-01T00:00:00.000Z' },
            visit: { updatedThrough: '2026-08-01T00:00:00.000Z' },
          },
        },
      },
      'incremental',
      client,
    )

    expect(client.listPatients).toHaveBeenCalledWith({
      updatedSince: new Date('2026-08-01T00:00:00.000Z'),
    })
    expect(client.listAppointments).toHaveBeenCalled()
    expect(client.listInsurancePolicies).not.toHaveBeenCalled()
    expect(client.listDevices).not.toHaveBeenCalled()
    expect(client.listSaleItems).not.toHaveBeenCalled()
    const succeeded = kindsSucceededFrom(runUpdate)
    expect(succeeded).toContain('patient')
    expect(succeeded).toContain('visit')
    expect(succeeded).not.toContain('patient_policy')
    expect(succeeded).not.toContain('device')
    expect(succeeded).not.toContain('line_item')
  })

  it('attended full while ungated lists patients without updatedSince and still skips policy/device/sale-item', async () => {
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(service, { patientCsvImportedAt: null, harvestState: null }, 'full', client)

    expect(client.listPatients).toHaveBeenCalledWith({ updatedSince: undefined })
    expect(client.listInsurancePolicies).not.toHaveBeenCalled()
    expect(client.listDevices).not.toHaveBeenCalled()
    expect(client.listSaleItems).not.toHaveBeenCalled()
    const succeeded = kindsSucceededFrom(runUpdate)
    expect(succeeded).toContain('patient')
    expect(succeeded).not.toContain('patient_policy')
    expect(succeeded).not.toContain('device')
    expect(succeeded).not.toContain('line_item')
  })

  it('remap-skip does not put line_item in kinds_succeeded or advance that watermark', async () => {
    const runUpdate = vi.fn()
    const ds = {
      transaction: async (fn: (m: { getRepository: () => unknown }) => Promise<unknown>) =>
        fn({
          getRepository: () => ({
            update: runUpdate,
            find: vi.fn().mockResolvedValue([]),
            findOne: vi.fn().mockResolvedValue(null),
            findOneBy: vi.fn(),
            count: vi.fn().mockResolvedValue(1),
          }),
        }),
      getRepository: (entity: { name?: string }) => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue(
          entity.name === 'OrgEhrConnection' ? { billingIdsRemappedAt: null } : null,
        ),
        findOneBy: vi.fn(),
        count: vi.fn().mockResolvedValue(1),
      }),
    } as unknown as DataSource
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(
      service,
      {
        patientCsvImportedAt: OPEN_GATE,
        harvestState: {
          incremental: {
            patient: { updatedThrough: '2026-08-01T00:00:00.000Z' },
            visit: { updatedThrough: '2026-08-01T00:00:00.000Z' },
            line_item: { updatedThrough: '2026-08-01T00:00:00.000Z' },
          },
        },
      },
      'incremental',
      client,
    )

    expect(client.listSaleItems).not.toHaveBeenCalled()
    const succeeded = kindsSucceededFrom(runUpdate)
    expect(succeeded).not.toContain('line_item')
    const state = persistedHarvestState(runUpdate)
    expect(getIncrementalUpdatedThrough(state, 'line_item')).toBe('2026-08-01T00:00:00.000Z')
  })
})

describe('Import pending drain', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockImportAppliedRows.n = 0
    mockImportMaxSourceUpdatedAt.value = null
    mockWalker.remaining = 0
    mockWalker.budgetStopped = false
    mockWalker.elapsedMs = 0
  })

  it('drain-empty still inits file-max watermarks and harvests residual', async () => {
    mockImportAppliedRows.n = 1
    mockImportMaxSourceUpdatedAt.value = FILE_MAX
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(
      service,
      { patientCsvImportedAt: null, harvestState: null },
      'incremental',
      client,
      'all',
      { importPendingFeedFiles: true, splitGet: {}, drainUntilEmpty: true },
    )

    expect(vi.mocked(importPendingFeedFiles)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(importPendingFeedFiles)).toHaveBeenCalledWith(
      expect.objectContaining({ budgetMs: FEED_IMPORT_DRAIN_BUDGET_MS, drainUntilEmpty: true }),
    )
    expect(client.listTags).toHaveBeenCalled()
    expect(client.listPatients).toHaveBeenCalledWith({ updatedSince: FILE_MAX })
    expect(kindsSucceededFrom(runUpdate)).toContain('patient')
    const drain = runUpdate.mock.calls
      .map((c) => c[1] as { errorsSummary?: { feed_drain?: { skipResidual?: boolean } } })
      .find((patch) => patch.errorsSummary?.feed_drain != null)?.errorsSummary?.feed_drain
    expect(drain).toEqual(expect.objectContaining({ drainUntilEmpty: true, skipResidual: false }))
    expect(getIncrementalUpdatedThrough(persistedHarvestState(runUpdate), 'patient')).toBe(
      FILE_MAX.toISOString(),
    )
    const runPatch = runUpdate.mock.calls
      .map((c) => c[1] as { status?: string; errorsSummary?: unknown })
      .find((patch) => patch.errorsSummary != null)
    expect(
      shouldClearPendingFileImport({
        remaining: 0,
        status: runPatch?.status ?? 'failed',
        errorsSummary: runPatch?.errorsSummary,
      }),
    ).toBe(true)
  })

  it('drain without splitGet still writes feed_drain skipResidual false and harvests residual', async () => {
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(
      service,
      {
        patientCsvImportedAt: OPEN_GATE,
        harvestState: {
          incremental: {
            patient: { updatedThrough: FILE_MAX.toISOString() },
            visit: { updatedThrough: FILE_MAX.toISOString() },
            line_item: { updatedThrough: FILE_MAX.toISOString() },
          },
          policyCatchUpAfterCsvGate: 'v1',
        },
      },
      'incremental',
      client,
      'all',
      { importPendingFeedFiles: true, drainUntilEmpty: true },
    )

    expect(vi.mocked(importPendingFeedFiles)).not.toHaveBeenCalled()
    expect(client.listTags).toHaveBeenCalled()
    expect(client.listPatients).toHaveBeenCalled()
    const drain = runUpdate.mock.calls
      .map((c) => c[1] as { errorsSummary?: { feed_drain?: { remaining?: number } } })
      .find((patch) => patch.errorsSummary?.feed_drain != null)?.errorsSummary?.feed_drain
    expect(drain).toEqual(
      expect.objectContaining({
        drainUntilEmpty: true,
        remaining: 0,
        budgetStopped: false,
        skipResidual: false,
        walkerElapsedMs: 0,
      }),
    )
    const runPatch = runUpdate.mock.calls
      .map((c) => c[1] as { status?: string; errorsSummary?: unknown })
      .find((patch) => patch.errorsSummary != null)
    expect(
      shouldClearPendingFileImport({
        remaining: 0,
        status: runPatch?.status ?? 'failed',
        errorsSummary: runPatch?.errorsSummary,
      }),
    ).toBe(true)
  })

  it('ordinary tick still harvests residual after a 20-minute walker stop', async () => {
    mockWalker.budgetStopped = true
    mockWalker.elapsedMs = FEED_IMPORT_TICK_BUDGET_MS
    mockImportAppliedRows.n = 1
    mockImportMaxSourceUpdatedAt.value = FILE_MAX
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(
      service,
      { patientCsvImportedAt: null, harvestState: null },
      'incremental',
      client,
      'all',
      { importPendingFeedFiles: true, splitGet: {} },
    )

    expect(client.listPatients).toHaveBeenCalled()
    expect(vi.mocked(importPendingFeedFiles)).toHaveBeenCalledWith(
      expect.objectContaining({ budgetMs: FEED_IMPORT_TICK_BUDGET_MS }),
    )
  })

  it('6a budget-stop skips residual and still runs metadata', async () => {
    mockWalker.budgetStopped = true
    mockWalker.remaining = 2
    mockImportAppliedRows.n = 1
    mockImportMaxSourceUpdatedAt.value = FILE_MAX
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(
      service,
      { patientCsvImportedAt: null, harvestState: null },
      'incremental',
      client,
      'all',
      { importPendingFeedFiles: true, splitGet: {}, drainUntilEmpty: true },
    )

    expect(client.listTags).toHaveBeenCalled()
    expect(client.listPatients).not.toHaveBeenCalled()
    expect(kindsSucceededFrom(runUpdate)).not.toContain('patient')
  })

  it('wait-only remaining after a short walker still harvests residual', async () => {
    mockWalker.remaining = 1
    mockWalker.elapsedMs = 2_000
    mockImportAppliedRows.n = 1
    mockImportMaxSourceUpdatedAt.value = FILE_MAX
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(
      service,
      { patientCsvImportedAt: null, harvestState: null },
      'incremental',
      client,
      'all',
      { importPendingFeedFiles: true, splitGet: {}, drainUntilEmpty: true },
    )

    expect(client.listPatients).toHaveBeenCalled()
  })

  it('empty remaining after a long walker skips residual', async () => {
    mockWalker.remaining = 0
    mockWalker.elapsedMs = FEED_IMPORT_TICK_BUDGET_MS + 1
    mockImportAppliedRows.n = 1
    mockImportMaxSourceUpdatedAt.value = FILE_MAX
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(
      service,
      { patientCsvImportedAt: null, harvestState: null },
      'incremental',
      client,
      'all',
      { importPendingFeedFiles: true, splitGet: {}, drainUntilEmpty: true },
    )

    expect(client.listTags).toHaveBeenCalled()
    expect(client.listPatients).not.toHaveBeenCalled()
  })

  it('wait-only remaining after a long walker skips residual', async () => {
    mockWalker.remaining = 1
    mockWalker.elapsedMs = FEED_IMPORT_TICK_BUDGET_MS + 1
    mockImportAppliedRows.n = 1
    mockImportMaxSourceUpdatedAt.value = FILE_MAX
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(
      service,
      { patientCsvImportedAt: null, harvestState: null },
      'incremental',
      client,
      'all',
      { importPendingFeedFiles: true, splitGet: {}, drainUntilEmpty: true },
    )

    expect(client.listTags).toHaveBeenCalled()
    expect(client.listPatients).not.toHaveBeenCalled()
  })

  it('persists FILE_MAX harvest_state before metadata; lost-lease does not lose it', async () => {
    mockWalker.remaining = 1
    mockWalker.elapsedMs = FEED_IMPORT_TICK_BUDGET_MS + 1
    mockImportAppliedRows.n = 1
    mockImportMaxSourceUpdatedAt.value = FILE_MAX
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await expect(
      executeHarvest(
        service,
        { patientCsvImportedAt: null, harvestState: null },
        'incremental',
        client,
        'all',
        { importPendingFeedFiles: true, splitGet: {}, drainUntilEmpty: true },
        'lost-lease',
      ),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)

    const early = runUpdate.mock.calls
      .map((c) => c[1] as { harvestState?: HarvestState; finishedAt?: Date })
      .find((patch) => patch.harvestState != null && patch.finishedAt == null)
    expect(getIncrementalUpdatedThrough(early?.harvestState, 'patient')).toBe(FILE_MAX.toISOString())
    expect(client.listPatients).not.toHaveBeenCalled()
  })

  it('a later empty tick does not overwrite FILE_MAX with run.startedAt', async () => {
    const runUpdate = vi.fn()
    const client = spyClient()
    const service = new CdrHarvestService({
      dataSource: harvestDs(runUpdate),
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvest(
      service,
      {
        patientCsvImportedAt: OPEN_GATE,
        harvestState: {
          incremental: {
            patient: { updatedThrough: FILE_MAX.toISOString() },
            visit: { updatedThrough: FILE_MAX.toISOString() },
            line_item: { updatedThrough: FILE_MAX.toISOString() },
          },
          policyCatchUpAfterCsvGate: 'v1',
        },
      },
      'incremental',
      client,
      'all',
      { importPendingFeedFiles: true, splitGet: {}, drainUntilEmpty: true },
    )

    expect(getIncrementalUpdatedThrough(persistedHarvestState(runUpdate), 'patient')).toBe(
      FILE_MAX.toISOString(),
    )
    expect(client.listPatients).toHaveBeenCalledWith({ updatedSince: FILE_MAX })
  })
})
