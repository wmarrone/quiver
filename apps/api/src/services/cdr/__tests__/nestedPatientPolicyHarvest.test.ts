import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { POLICY_CATCH_UP_AFTER_CSV_GATE, POLICY_LIST_SOURCE_PRACTICE_WIDE } from '@quiver/types'
import { importPendingFeedFiles } from '../sunoFeed/importPendingFeedFiles'
import { CdrHarvestService, type KindCounts } from '../CdrHarvestService'
import type { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import type { Org } from '../../../entities/Org'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { SunoClient } from '../../../cdr/adapters/suno/SunoClient'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrPatientPolicy } from '../../../entities/CdrPatientPolicy'
import { upsertCdrSourceCapture } from '../CdrCaptureUpsert'
import { appendAuditEvent } from '../../audit/AuditLogWriter'

vi.mock('../CdrCaptureUpsert', () => ({
  upsertCdrSourceCapture: vi.fn().mockResolvedValue({ captureId: '99', wasNew: true }),
}))

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn().mockResolvedValue(undefined),
}))

const { mockImportAppliedRows, mockImportMaxSourceUpdatedAt } = vi.hoisted(() => ({
  mockImportAppliedRows: { n: 1 },
  mockImportMaxSourceUpdatedAt: { value: null as Date | null },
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
    },
  ),
}))

const OPEN_GATE = new Date('2026-09-08T00:00:00.000Z')

const WATERMARKED_NEST_STATE = {
  policyListSource: POLICY_LIST_SOURCE_PRACTICE_WIDE,
  policyCatchUpAfterCsvGate: POLICY_CATCH_UP_AFTER_CSV_GATE,
  incremental: {
    patient: { updatedThrough: '2026-08-01T00:00:00.000Z' },
    patient_policy: { updatedThrough: '2026-08-01T00:00:00.000Z' },
  },
} as const

function emptyKindCounts(): KindCounts {
  return {
    clinic: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    ehr_user: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    appointment_type: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    tag: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    managed_care_plan: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    referral_source: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    patient: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    patient_policy: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    visit: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    device: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    line_item: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    intake_submission: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    noah_clinical: { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
  }
}

function patientPayload(id: number) {
  return {
    id,
    first_name: `Given${id}`,
    last_name: `Family${id}`,
    practice: { id: 42 },
    is_active: true,
    updated_at: '2026-06-01T12:00:00.000Z',
  }
}

function policyPayload(id: number, patientId: number) {
  return {
    id,
    patient: { id: patientId },
    plan_name: `Plan ${id}`,
    is_active: true,
    practice: { id: 42 },
  }
}

function emptyListClient(overrides: Record<string, unknown> = {}) {
  return {
    listClinics: async function* () {},
    listUsers: async function* () {},
    listStaff: async function* () {},
    listTags: async function* () {},
    listManagedCarePlans: async function* () {},
    listReferralSources: async function* () {},
    listPatients: async function* () {},
    listInsurancePolicies: async function* () {},
    listAppointments: async function* () {},
    listDevices: async function* () {},
    listSaleItems: async function* () {},
    ...overrides,
  }
}

function policyAwareManager() {
  return {
    query: vi.fn(),
    getRepository: (entity: unknown) => {
      if (entity === CdrPatient) {
        return {
          findOne: vi.fn().mockImplementation(async ({ where }: { where: { ehrId: string } }) => ({
            id: Number(where.ehrId),
            ehrId: where.ehrId,
          })),
          findOneBy: vi.fn(),
          create: (row: object) => row,
          save: vi.fn(async (row: { ehrId?: string; id?: number }) => ({
            ...row,
            id: row.id ?? Number(row.ehrId),
          })),
          update: vi.fn(),
        }
      }
      if (entity === CdrPatientPolicy) {
        return {
          findOne: vi.fn().mockResolvedValue(null),
          create: (row: object) => row,
          save: vi.fn(async (row: { ehrId?: string }) => ({
            ...row,
            id: Number(row.ehrId),
          })),
        }
      }
      return {
        findOne: vi.fn().mockResolvedValue(null),
        findOneBy: vi.fn(),
        create: (row: object) => row,
        save: vi.fn(async (row: object) => row),
        update: vi.fn(),
      }
    },
  }
}

function harvestKind(
  service: CdrHarvestService,
  client: SunoClient,
  mode: 'incremental' | 'full',
  counts = emptyKindCounts(),
  harvestState: object = {},
  patientCsvImportedAt: Date | null = OPEN_GATE,
) {
  return (
    service as unknown as {
      harvestKind: (...args: unknown[]) => Promise<{
        nestedPolicyFailedPatientEhrIds: string[]
        nestedPatientPolicies: boolean
      }>
    }
  ).harvestKind(
    { id: 10, ehrSystem: 1, ehrPracticeId: '42' } as Org,
    { id: '1', actorUserId: 5 } as CdrIngestionRun,
    client,
    'patient',
    counts,
    mode,
    harvestState,
    undefined,
    patientCsvImportedAt,
  )
}

async function executeHarvestOn(
  service: CdrHarvestService,
  connection: Partial<OrgEhrConnection>,
  mode: 'incremental' | 'full',
  client: unknown,
  feed?: { importPendingFeedFiles?: boolean; splitGet?: unknown },
) {
  vi.spyOn(
    service as unknown as { resolveBearerToken: () => Promise<string> },
    'resolveBearerToken',
  ).mockResolvedValue('tok')
  vi.spyOn(
    service as unknown as { createHarvestClient: () => Promise<unknown> },
    'createHarvestClient',
  ).mockResolvedValue(client)
  vi.spyOn(
    service as unknown as { harvestAppointmentTypeKind: () => Promise<void> },
    'harvestAppointmentTypeKind',
  ).mockResolvedValue(undefined)
  vi.spyOn(
    service as unknown as {
      harvestVisitKind: () => Promise<{ windows: unknown[]; error: unknown }>
    },
    'harvestVisitKind',
  ).mockResolvedValue({ windows: [], error: null })
  vi.spyOn(
    service as unknown as { harvestDeviceKind: () => Promise<{ skipped?: boolean }> },
    'harvestDeviceKind',
  ).mockResolvedValue({})
  vi.spyOn(
    service as unknown as { harvestSaleItemKind: () => Promise<{ error?: unknown }> },
    'harvestSaleItemKind',
  ).mockResolvedValue({})

  await (
    service as unknown as { executeHarvest: (...args: unknown[]) => Promise<void> }
  ).executeHarvest(
    { id: 10, ehrSystem: 1, ehrPracticeId: '42' } as Org,
    { id: 3, harvestState: null, ...connection } as OrgEhrConnection,
    { id: '1', actorUserId: 5, startedAt: new Date('2026-08-29T00:00:00.000Z') } as CdrIngestionRun,
    mode,
    'all',
    undefined,
    feed,
  )
}

describe('practice-wide and nested patient policy harvest', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockImportAppliedRows.n = 1
  })

  it('appointment-style { id, name } embed without updated_at skips the policy and does not throw', async () => {
    vi.mocked(upsertCdrSourceCapture).mockResolvedValue({ captureId: '2', wasNew: true })
    const policySave = vi.fn()
    const patientSave = vi.fn()
    const manager = {
      getRepository: (entity: unknown) => {
        if (entity === CdrPatient) {
          return {
            findOne: vi.fn().mockResolvedValue(null),
            create: (row: object) => row,
            save: patientSave,
            update: vi.fn(),
          }
        }
        if (entity === CdrPatientPolicy) {
          return {
            findOne: vi.fn().mockResolvedValue(null),
            create: (row: object) => row,
            save: policySave,
          }
        }
        return { findOne: vi.fn(), create: (row: object) => row, save: vi.fn() }
      },
    }
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({ update: vi.fn() }),
    } as unknown as DataSource

    const client = {
      listInsurancePolicies: async function* () {
        yield {
          id: 10,
          patient: { id: 501, name: 'Ada Lovelace' },
          plan_name: 'Plan',
          is_active: true,
          practice: { id: 42 },
        }
      },
    } as unknown as SunoClient

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })
    const counts = emptyKindCounts()

    await expect(
      (
        service as unknown as {
          harvestPoliciesForPatient: (...args: unknown[]) => Promise<boolean>
        }
      ).harvestPoliciesForPatient(
        { id: 10, ehrSystem: 1, ehrPracticeId: '42' } as Org,
        { id: '1', actorUserId: 5 } as CdrIngestionRun,
        client,
        counts,
        '501',
      ),
    ).resolves.toBe(true)

    expect(policySave).not.toHaveBeenCalled()
    expect(patientSave).not.toHaveBeenCalled()
  })

  it('incremental harvestKind nests ?patient= even when the capture hash is unchanged', async () => {
    vi.mocked(upsertCdrSourceCapture)
      .mockResolvedValueOnce({ captureId: '1', wasNew: false })
      .mockResolvedValue({ captureId: '2', wasNew: true })

    const listInsurancePolicies = vi.fn(async function* (opts: { patientEhrId?: string }) {
      yield policyPayload(10, Number(opts.patientEhrId))
    })
    const client = {
      listPatients: async function* () {
        yield patientPayload(1803042)
        yield patientPayload(1803043)
      },
      listInsurancePolicies,
    } as unknown as SunoClient

    const savedPolicies: Array<{ ehrId?: string; patientId?: number }> = []
    const manager = {
      query: vi.fn(),
      getRepository: (entity: unknown) => {
        if (entity === CdrPatient) {
          return {
            findOne: vi
              .fn()
              .mockImplementation(async ({ where }: { where: { ehrId: string } }) => ({
                id: Number(where.ehrId),
                ehrId: where.ehrId,
              })),
            findOneBy: vi.fn(),
            create: (row: object) => row,
            save: vi.fn(async (row: { ehrId?: string; id?: number }) => ({
              ...row,
              id: row.id ?? Number(row.ehrId),
            })),
            update: vi.fn(),
          }
        }
        if (entity === CdrPatientPolicy) {
          return {
            findOne: vi.fn().mockResolvedValue(null),
            create: (row: object) => row,
            save: vi.fn(async (row: { ehrId?: string; patientId?: number }) => {
              savedPolicies.push(row)
              return { ...row, id: Number(row.ehrId) }
            }),
          }
        }
        return {
          findOne: vi.fn().mockResolvedValue(null),
          create: (row: object) => row,
          save: vi.fn(async (row: object) => row),
        }
      },
    }

    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: vi.fn(),
        findOne: vi.fn(),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    const counts = emptyKindCounts()
    const result = await harvestKind(service, client, 'incremental', counts, WATERMARKED_NEST_STATE)

    expect(result.nestedPatientPolicies).toBe(true)
    expect(result.nestedPolicyFailedPatientEhrIds).toEqual([])
    expect(listInsurancePolicies).toHaveBeenCalledTimes(2)
    expect(listInsurancePolicies).toHaveBeenNthCalledWith(1, { patientEhrId: '1803042' })
    expect(listInsurancePolicies).toHaveBeenNthCalledWith(2, { patientEhrId: '1803043' })
    expect(listInsurancePolicies.mock.calls.some((c) => 'updatedSince' in (c[0] ?? {}))).toBe(false)
    expect(savedPolicies.map((p) => p.patientId)).toEqual([1803042, 1803043])
    expect(counts.patient_policy.created).toBe(2)

    expect(appendAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'cdr_patient_policy.create',
        resourceType: 'cdr_patient_policy',
        details: { ehrId: '10', source: 'harvest' },
      }),
    )
  })

  it('full harvestKind does not nest ?patient=', async () => {
    const listInsurancePolicies = vi.fn(async function* () {
      yield policyPayload(10, 1)
    })
    const client = {
      listPatients: async function* () {
        yield patientPayload(1)
      },
      listInsurancePolicies,
    } as unknown as SunoClient

    const ds = {
      transaction: async (fn: (m: ReturnType<typeof policyAwareManager>) => Promise<unknown>) =>
        fn(policyAwareManager()),
      getRepository: () => ({ update: vi.fn() }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    const result = await harvestKind(
      service,
      client,
      'full',
      emptyKindCounts(),
      WATERMARKED_NEST_STATE,
    )
    expect(result.nestedPatientPolicies).toBe(false)
    expect(result.nestedPolicyFailedPatientEhrIds).toEqual([])
    expect(listInsurancePolicies).not.toHaveBeenCalled()
  })

  it('harvestKind does not nest when harvestState is empty', async () => {
    const listInsurancePolicies = vi.fn(async function* () {
      yield policyPayload(10, 1)
    })
    const client = {
      listPatients: async function* () {
        yield patientPayload(1)
      },
      listInsurancePolicies,
    } as unknown as SunoClient

    const ds = {
      transaction: async (fn: (m: ReturnType<typeof policyAwareManager>) => Promise<unknown>) =>
        fn(policyAwareManager()),
      getRepository: () => ({ update: vi.fn() }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    const result = await harvestKind(service, client, 'incremental')
    expect(result.nestedPatientPolicies).toBe(false)
    expect(listInsurancePolicies).not.toHaveBeenCalled()
  })

  it('harvestKind does not nest when the patient-CSV gate is closed', async () => {
    const listInsurancePolicies = vi.fn(async function* () {
      yield policyPayload(10, 1)
    })
    const client = {
      listPatients: async function* () {
        yield patientPayload(1)
      },
      listInsurancePolicies,
    } as unknown as SunoClient

    const ds = {
      transaction: async (fn: (m: ReturnType<typeof policyAwareManager>) => Promise<unknown>) =>
        fn(policyAwareManager()),
      getRepository: () => ({ update: vi.fn() }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    const result = await harvestKind(
      service,
      client,
      'incremental',
      emptyKindCounts(),
      WATERMARKED_NEST_STATE,
      null,
    )
    expect(result.nestedPatientPolicies).toBe(false)
    expect(listInsurancePolicies).not.toHaveBeenCalled()
  })

  it('continues the patient walk when one nested policy fetch fails', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: { patientEhrId?: string }) {
      if (opts.patientEhrId === '1') {
        throw new Error('Suno 500')
      }
      yield policyPayload(11, 2)
    })
    const client = {
      listPatients: async function* () {
        yield patientPayload(1)
        yield patientPayload(2)
      },
      listInsurancePolicies,
    } as unknown as SunoClient

    const ds = {
      transaction: async (fn: (m: ReturnType<typeof policyAwareManager>) => Promise<unknown>) =>
        fn(policyAwareManager()),
      getRepository: () => ({ update: vi.fn() }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    const counts = emptyKindCounts()
    const result = await harvestKind(service, client, 'incremental', counts, WATERMARKED_NEST_STATE)

    expect(result.nestedPatientPolicies).toBe(true)
    expect(result.nestedPolicyFailedPatientEhrIds).toEqual(['1'])
    expect(listInsurancePolicies).toHaveBeenCalledTimes(2)
    expect(counts.patient.seen).toBe(2)
    expect(counts.patient_policy.created).toBe(1)
    expect(counts.patient_policy.skipped).toBe(1)
  })

  it('unscoped incremental list catch-up has no updatedSince and does not nest', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: {
      patientEhrId?: string
      updatedSince?: Date
    }) {
      if (opts.patientEhrId != null) {
        yield policyPayload(10, Number(opts.patientEhrId))
        return
      }
      yield policyPayload(20, 9)
    })
    const client = emptyListClient({
      listPatients: async function* () {
        yield patientPayload(9)
      },
      listInsurancePolicies,
    })

    const runUpdate = vi.fn()
    const manager = policyAwareManager()
    manager.getRepository = ((entity: unknown) => {
      const repo = policyAwareManager().getRepository(entity)
      return { ...repo, update: runUpdate }
    }) as typeof manager.getRepository
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvestOn(
      service,
      { patientCsvImportedAt: OPEN_GATE, harvestState: null },
      'incremental',
      client,
    )

    const nested = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId != null,
    )
    const listKind = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId == null,
    )
    expect(nested).toHaveLength(0)
    expect(listKind).toHaveLength(1)
    expect((listKind[0][0] as { updatedSince?: Date }).updatedSince).toBeUndefined()

    const harvestState = runUpdate.mock.calls
      .map(
        (c) =>
          c[1] as {
            harvestState?: {
              policyListSource?: string
              incremental?: { patient_policy?: { updatedThrough?: string | null } }
            }
          },
      )
      .find((patch) => patch.harvestState != null)?.harvestState
    expect(harvestState?.policyListSource).toBe(POLICY_LIST_SOURCE_PRACTICE_WIDE)
    expect(harvestState?.incremental?.patient_policy?.updatedThrough).toBe(
      '2026-08-29T00:00:00.000Z',
    )
  })

  it('stale policy watermark is ignored on the first successful practice-wide list', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: {
      patientEhrId?: string
      updatedSince?: Date
    }) {
      if (opts.patientEhrId != null) {
        yield policyPayload(10, Number(opts.patientEhrId))
        return
      }
      yield policyPayload(20, 9)
    })
    const client = emptyListClient({
      listPatients: async function* () {
        yield patientPayload(9)
      },
      listInsurancePolicies,
    })

    const runUpdate = vi.fn()
    const manager = policyAwareManager()
    manager.getRepository = ((entity: unknown) => {
      const repo = policyAwareManager().getRepository(entity)
      return { ...repo, update: runUpdate }
    }) as typeof manager.getRepository
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvestOn(
      service,
      {
        patientCsvImportedAt: OPEN_GATE,
        harvestState: {
          incremental: { patient_policy: { updatedThrough: '2026-07-01T00:00:00.000Z' } },
        },
      },
      'incremental',
      client,
    )

    const nested = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId != null,
    )
    const listKind = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId == null,
    )
    expect(nested).toHaveLength(0)
    expect(listKind).toHaveLength(1)
    expect((listKind[0][0] as { updatedSince?: Date }).updatedSince).toBeUndefined()

    const harvestState = runUpdate.mock.calls
      .map(
        (c) =>
          c[1] as {
            harvestState?: {
              policyListSource?: string
              incremental?: { patient_policy?: { updatedThrough?: string | null } }
            }
          },
      )
      .find((patch) => patch.harvestState != null)?.harvestState
    expect(harvestState?.policyListSource).toBe(POLICY_LIST_SOURCE_PRACTICE_WIDE)
    expect(harvestState?.incremental?.patient_policy?.updatedThrough).toBe(
      '2026-08-29T00:00:00.000Z',
    )
  })

  it('first CSV gate-open this run nulls a stale practice-wide policy watermark and does not nest', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: {
      patientEhrId?: string
      updatedSince?: Date
    }) {
      if (opts.patientEhrId != null) {
        yield policyPayload(10, Number(opts.patientEhrId))
        return
      }
      yield policyPayload(20, 9)
    })
    const client = emptyListClient({
      listPatients: async function* () {
        yield patientPayload(9)
      },
      listInsurancePolicies,
    })

    const runUpdate = vi.fn()
    const manager = policyAwareManager()
    manager.getRepository = ((entity: unknown) => {
      const repo = policyAwareManager().getRepository(entity)
      return { ...repo, update: runUpdate }
    }) as typeof manager.getRepository
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvestOn(
      service,
      {
        patientCsvImportedAt: null,
        harvestState: {
          policyListSource: POLICY_LIST_SOURCE_PRACTICE_WIDE,
          incremental: {
            patient: { updatedThrough: '2026-08-01T00:00:00.000Z' },
            patient_policy: { updatedThrough: '2026-07-01T00:00:00.000Z' },
          },
        },
      },
      'incremental',
      client,
      { importPendingFeedFiles: true, splitGet: {} },
    )

    expect(importPendingFeedFiles).toHaveBeenCalled()
    const nested = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId != null,
    )
    const listKind = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId == null,
    )
    expect(nested).toHaveLength(0)
    expect(listKind).toHaveLength(1)
    expect((listKind[0][0] as { updatedSince?: Date }).updatedSince).toBeUndefined()

    const harvestState = runUpdate.mock.calls
      .map(
        (c) =>
          c[1] as {
            harvestState?: {
              policyCatchUpAfterCsvGate?: boolean
              policyListSource?: string
              incremental?: { patient_policy?: { updatedThrough?: string | null } }
            }
          },
      )
      .find((patch) => patch.harvestState != null)?.harvestState
    expect(harvestState?.policyCatchUpAfterCsvGate).toBe(POLICY_CATCH_UP_AFTER_CSV_GATE)
    expect(harvestState?.policyListSource).toBe(POLICY_LIST_SOURCE_PRACTICE_WIDE)
    expect(harvestState?.incremental?.patient_policy?.updatedThrough).toBe(
      '2026-08-29T00:00:00.000Z',
    )
  })

  it('zero-row patient import does not open the CSV gate or force a policy catch-up', async () => {
    mockImportAppliedRows.n = 0
    const listInsurancePolicies = vi.fn(async function* (opts: {
      patientEhrId?: string
      updatedSince?: Date
    }) {
      if (opts.patientEhrId != null) {
        yield policyPayload(10, Number(opts.patientEhrId))
        return
      }
      yield policyPayload(20, 9)
    })
    const client = emptyListClient({
      listPatients: async function* () {
        yield patientPayload(9)
      },
      listInsurancePolicies,
    })

    const runUpdate = vi.fn()
    const manager = policyAwareManager()
    manager.getRepository = ((entity: unknown) => {
      const repo = policyAwareManager().getRepository(entity)
      return { ...repo, update: runUpdate }
    }) as typeof manager.getRepository
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvestOn(
      service,
      {
        patientCsvImportedAt: null,
        harvestState: {
          policyListSource: POLICY_LIST_SOURCE_PRACTICE_WIDE,
          incremental: {
            patient: { updatedThrough: '2026-08-01T00:00:00.000Z' },
            patient_policy: { updatedThrough: '2026-07-01T00:00:00.000Z' },
          },
        },
      },
      'incremental',
      client,
      { importPendingFeedFiles: true, splitGet: {} },
    )

    expect(importPendingFeedFiles).toHaveBeenCalled()
    const nested = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId != null,
    )
    const listKind = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId == null,
    )
    expect(nested).toHaveLength(0)
    expect(listKind).toHaveLength(0)

    const harvestState = runUpdate.mock.calls
      .map(
        (c) =>
          c[1] as {
            harvestState?: {
              policyCatchUpAfterCsvGate?: boolean
              incremental?: { patient_policy?: { updatedThrough?: string | null } }
            }
          },
      )
      .find((patch) => patch.harvestState != null)?.harvestState
    expect(harvestState?.policyCatchUpAfterCsvGate).toBeUndefined()
    expect(harvestState?.incremental?.patient_policy?.updatedThrough).toBe(
      '2026-07-01T00:00:00.000Z',
    )
  })

  it('crash retry with gate already open and missing stamp does not nest', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: {
      patientEhrId?: string
      updatedSince?: Date
    }) {
      if (opts.patientEhrId != null) {
        yield policyPayload(10, Number(opts.patientEhrId))
        return
      }
      yield policyPayload(20, 9)
    })
    const client = emptyListClient({
      listPatients: async function* () {
        yield patientPayload(9)
      },
      listInsurancePolicies,
    })

    const runUpdate = vi.fn()
    const manager = policyAwareManager()
    manager.getRepository = ((entity: unknown) => {
      const repo = policyAwareManager().getRepository(entity)
      return { ...repo, update: runUpdate }
    }) as typeof manager.getRepository
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvestOn(
      service,
      {
        patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z'),
        harvestState: {
          policyListSource: POLICY_LIST_SOURCE_PRACTICE_WIDE,
          incremental: {
            patient: { updatedThrough: '2026-08-01T00:00:00.000Z' },
            patient_policy: { updatedThrough: '2026-07-01T00:00:00.000Z' },
          },
          pendingNestedPolicyPatientEhrIds: ['9'],
        },
      },
      'incremental',
      client,
    )

    const nested = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId != null,
    )
    const listKind = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId == null,
    )
    expect(nested).toHaveLength(0)
    expect(listKind).toHaveLength(1)
    expect((listKind[0][0] as { updatedSince?: Date }).updatedSince).toBeUndefined()

    const harvestState = runUpdate.mock.calls
      .map(
        (c) =>
          c[1] as {
            harvestState?: {
              policyCatchUpAfterCsvGate?: boolean
              incremental?: { patient_policy?: { updatedThrough?: string | null } }
              pendingNestedPolicyPatientEhrIds?: string[]
            }
          },
      )
      .find((patch) => patch.harvestState != null)?.harvestState
    expect(harvestState?.policyCatchUpAfterCsvGate).toBe(POLICY_CATCH_UP_AFTER_CSV_GATE)
    expect(harvestState?.incremental?.patient_policy?.updatedThrough).toBe(
      '2026-08-29T00:00:00.000Z',
    )
    expect(harvestState?.pendingNestedPolicyPatientEhrIds).toBeUndefined()
  })

  it('no-nest run leaves pending nested ids when the policy list fails', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: { patientEhrId?: string }) {
      if (opts.patientEhrId != null) {
        yield* []
        return
      }
      throw new Error('list 500')
    })
    const client = emptyListClient({
      listPatients: async function* () {
        yield patientPayload(9)
      },
      listInsurancePolicies,
    })

    const runUpdate = vi.fn()
    const manager = policyAwareManager()
    manager.getRepository = ((entity: unknown) => {
      const repo = policyAwareManager().getRepository(entity)
      return { ...repo, update: runUpdate }
    }) as typeof manager.getRepository
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvestOn(
      service,
      {
        patientCsvImportedAt: OPEN_GATE,
        harvestState: {
          policyListSource: POLICY_LIST_SOURCE_PRACTICE_WIDE,
          incremental: { patient_policy: { updatedThrough: null } },
          pendingNestedPolicyPatientEhrIds: ['9'],
        },
      },
      'incremental',
      client,
    )

    const nested = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId != null,
    )
    expect(nested).toHaveLength(0)

    const harvestState = runUpdate.mock.calls
      .map(
        (c) =>
          c[1] as {
            harvestState?: { pendingNestedPolicyPatientEhrIds?: string[] }
          },
      )
      .find((patch) => patch.harvestState != null)?.harvestState
    expect(harvestState?.pendingNestedPolicyPatientEhrIds).toEqual(['9'])
  })

  it('later incremental uses the policy watermark and nests yielded patients', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: {
      patientEhrId?: string
      updatedSince?: Date
    }) {
      if (opts.patientEhrId != null) {
        yield* []
        return
      }
      yield* []
    })
    const client = emptyListClient({
      listPatients: async function* () {
        yield patientPayload(9)
      },
      listInsurancePolicies,
    })

    const runUpdate = vi.fn()
    const manager = policyAwareManager()
    manager.getRepository = ((entity: unknown) => {
      const repo = policyAwareManager().getRepository(entity)
      return { ...repo, update: runUpdate }
    }) as typeof manager.getRepository
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvestOn(
      service,
      {
        patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z'),
        harvestState: { ...WATERMARKED_NEST_STATE },
      },
      'incremental',
      client,
    )

    const nested = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId != null,
    )
    const listKind = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId == null,
    )
    expect(listKind).toHaveLength(1)
    expect((listKind[0][0] as { updatedSince?: Date }).updatedSince).toEqual(
      new Date('2026-08-01T00:00:00.000Z'),
    )
    expect(nested).toHaveLength(1)
    expect(nested[0][0]).toEqual({ patientEhrId: '9' })
  })

  it('gated incremental inits a null patient watermark then nests on a watermarked policy list', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: {
      patientEhrId?: string
      updatedSince?: Date
    }) {
      if (opts.patientEhrId != null) {
        yield policyPayload(10, Number(opts.patientEhrId))
        return
      }
      yield* []
    })
    const client = emptyListClient({
      listPatients: async function* () {
        yield patientPayload(9)
      },
      listInsurancePolicies,
    })

    const runUpdate = vi.fn()
    const manager = policyAwareManager()
    manager.getRepository = ((entity: unknown) => {
      const repo = policyAwareManager().getRepository(entity)
      return { ...repo, update: runUpdate }
    }) as typeof manager.getRepository
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvestOn(
      service,
      {
        patientCsvImportedAt: OPEN_GATE,
        harvestState: {
          policyListSource: POLICY_LIST_SOURCE_PRACTICE_WIDE,
          policyCatchUpAfterCsvGate: POLICY_CATCH_UP_AFTER_CSV_GATE,
          incremental: {
            patient: { updatedThrough: null },
            patient_policy: { updatedThrough: '2026-08-01T00:00:00.000Z' },
          },
        },
      },
      'incremental',
      client,
    )

    const nested = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId != null,
    )
    const listKind = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId == null,
    )
    expect(nested).toHaveLength(1)
    expect(nested[0][0]).toEqual({ patientEhrId: '9' })
    expect(listKind).toHaveLength(1)
    expect((listKind[0][0] as { updatedSince?: Date }).updatedSince).toEqual(
      new Date('2026-08-01T00:00:00.000Z'),
    )
  })

  it('full executeHarvest calls the unscoped list and does not nest', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: { patientEhrId?: string }) {
      expect(opts.patientEhrId).toBeUndefined()
      yield* []
    })
    const client = emptyListClient({
      listPatients: async function* () {
        yield patientPayload(9)
      },
      listInsurancePolicies,
    })

    const runUpdate = vi.fn()
    const manager = policyAwareManager()
    manager.getRepository = ((entity: unknown) => {
      const repo = policyAwareManager().getRepository(entity)
      return { ...repo, update: runUpdate }
    }) as typeof manager.getRepository
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvestOn(
      service,
      { patientCsvImportedAt: OPEN_GATE, harvestState: null },
      'full',
      client,
    )

    expect(listInsurancePolicies).toHaveBeenCalledTimes(1)
    expect(listInsurancePolicies.mock.calls[0][0]).toEqual({ updatedSince: undefined })
  })

  it('unscoped incremental does not nest even when the policy list throws', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: { patientEhrId?: string }) {
      if (opts.patientEhrId != null) {
        throw new Error('nested 500')
      }
      yield* []
    })
    const client = emptyListClient({
      listPatients: async function* () {
        yield patientPayload(9)
      },
      listInsurancePolicies,
    })

    const runUpdate = vi.fn()
    const manager = policyAwareManager()
    manager.getRepository = ((entity: unknown) => {
      const repo = policyAwareManager().getRepository(entity)
      return { ...repo, update: runUpdate }
    }) as typeof manager.getRepository
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvestOn(
      service,
      { patientCsvImportedAt: OPEN_GATE, harvestState: null },
      'incremental',
      client,
    )

    const nested = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId != null,
    )
    expect(nested).toHaveLength(0)

    const summary = runUpdate.mock.calls
      .map(
        (c) =>
          c[1] as {
            errorsSummary?: {
              kind_errors?: unknown
              kinds_succeeded?: string[]
              nested_patient_policy_failures?: number
            }
          },
      )
      .find((patch) => patch.errorsSummary != null)?.errorsSummary
    expect(summary?.kind_errors).toEqual([])
    expect(summary?.kinds_succeeded).toContain('patient')
    expect(summary?.kinds_succeeded).toContain('patient_policy')
    expect(summary?.nested_patient_policy_failures).toBeUndefined()

    const harvestState = runUpdate.mock.calls
      .map(
        (c) =>
          c[1] as {
            harvestState?: {
              incremental?: { patient?: { updatedThrough?: string | null } }
              pendingNestedPolicyPatientEhrIds?: string[]
            }
          },
      )
      .find((patch) => patch.harvestState != null)?.harvestState
    expect(harvestState?.incremental?.patient?.updatedThrough).toBe('2026-08-29T00:00:00.000Z')
    expect(harvestState?.pendingNestedPolicyPatientEhrIds).toBeUndefined()
  })

  it('watermarked nested 500 persists a retry id without holding the patient watermark', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: { patientEhrId?: string }) {
      if (opts.patientEhrId != null) {
        throw new Error('nested 500')
      }
      yield* []
    })
    const client = emptyListClient({
      listPatients: async function* () {
        yield patientPayload(9)
      },
      listInsurancePolicies,
    })

    const runUpdate = vi.fn()
    const manager = policyAwareManager()
    manager.getRepository = ((entity: unknown) => {
      const repo = policyAwareManager().getRepository(entity)
      return { ...repo, update: runUpdate }
    }) as typeof manager.getRepository
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvestOn(
      service,
      {
        patientCsvImportedAt: OPEN_GATE,
        harvestState: { ...WATERMARKED_NEST_STATE },
      },
      'incremental',
      client,
    )

    const summary = runUpdate.mock.calls
      .map(
        (c) =>
          c[1] as {
            errorsSummary?: {
              kind_errors?: unknown
              kinds_succeeded?: string[]
              nested_patient_policy_failures?: number
            }
          },
      )
      .find((patch) => patch.errorsSummary != null)?.errorsSummary
    expect(summary?.kind_errors).toEqual([])
    expect(summary?.kinds_succeeded).toContain('patient')
    expect(summary?.nested_patient_policy_failures).toBe(1)

    const harvestState = runUpdate.mock.calls
      .map(
        (c) =>
          c[1] as {
            harvestState?: {
              incremental?: { patient?: { updatedThrough?: string | null } }
              pendingNestedPolicyPatientEhrIds?: string[]
            }
          },
      )
      .find((patch) => patch.harvestState != null)?.harvestState
    expect(harvestState?.incremental?.patient?.updatedThrough).toBe('2026-08-29T00:00:00.000Z')
    expect(harvestState?.pendingNestedPolicyPatientEhrIds).toEqual(['9'])
  })

  it('later incremental retries pending nested policy ids even when that patient is not yielded', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: { patientEhrId?: string }) {
      if (opts.patientEhrId != null) {
        yield policyPayload(10, Number(opts.patientEhrId))
        return
      }
      yield* []
    })
    const client = emptyListClient({
      listPatients: async function* () {},
      listInsurancePolicies,
    })

    const runUpdate = vi.fn()
    const manager = policyAwareManager()
    manager.getRepository = ((entity: unknown) => {
      const repo = policyAwareManager().getRepository(entity)
      return { ...repo, update: runUpdate }
    }) as typeof manager.getRepository
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvestOn(
      service,
      {
        patientCsvImportedAt: OPEN_GATE,
        harvestState: {
          ...WATERMARKED_NEST_STATE,
          pendingNestedPolicyPatientEhrIds: ['9'],
        },
      },
      'incremental',
      client,
    )

    const nested = listInsurancePolicies.mock.calls.filter(
      (c) => (c[0] as { patientEhrId?: string } | undefined)?.patientEhrId != null,
    )
    expect(nested).toHaveLength(1)
    expect(nested[0][0]).toEqual({ patientEhrId: '9' })

    const harvestState = runUpdate.mock.calls
      .map(
        (c) =>
          c[1] as {
            harvestState?: { pendingNestedPolicyPatientEhrIds?: string[] }
          },
      )
      .find((patch) => patch.harvestState != null)?.harvestState
    expect(harvestState?.pendingNestedPolicyPatientEhrIds).toBeUndefined()
  })

  it('policy list 500 records kind_errors and does not advance the policy watermark', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: { patientEhrId?: string }) {
      if (opts.patientEhrId != null) {
        yield* []
        return
      }
      throw new Error('list 500')
    })
    const client = emptyListClient({
      listPatients: async function* () {
        yield patientPayload(9)
      },
      listInsurancePolicies,
    })

    const runUpdate = vi.fn()
    const manager = policyAwareManager()
    manager.getRepository = ((entity: unknown) => {
      const repo = policyAwareManager().getRepository(entity)
      return { ...repo, update: runUpdate }
    }) as typeof manager.getRepository
    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({
        update: runUpdate,
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
        findOneBy: vi.fn(),
      }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    await executeHarvestOn(
      service,
      {
        patientCsvImportedAt: OPEN_GATE,
        harvestState: {
          incremental: { patient_policy: { updatedThrough: '2026-07-01T00:00:00.000Z' } },
        },
      },
      'incremental',
      client,
    )

    const summary = runUpdate.mock.calls
      .map(
        (c) =>
          c[1] as {
            errorsSummary?: { kind_errors?: { kind: string }[]; kinds_succeeded?: string[] }
          },
      )
      .find((patch) => patch.errorsSummary != null)?.errorsSummary
    expect(summary?.kind_errors?.some((e) => e.kind === 'patient_policy')).toBe(true)
    expect(summary?.kinds_succeeded).toContain('patient')
    expect(summary?.kinds_succeeded).not.toContain('patient_policy')

    const harvestState = runUpdate.mock.calls
      .map(
        (c) =>
          c[1] as {
            harvestState?: {
              policyListSource?: string
              incremental?: { patient_policy?: { updatedThrough?: string | null } }
            }
          },
      )
      .find((patch) => patch.harvestState != null)?.harvestState
    expect(harvestState?.policyListSource).toBe(POLICY_LIST_SOURCE_PRACTICE_WIDE)
    expect(harvestState?.incremental?.patient_policy?.updatedThrough).toBeNull()
  })
})
