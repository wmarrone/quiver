import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import {
  CdrHarvestService,
  NESTED_POLICY_FAILURES_FOR_KIND_ERROR,
  patientKindCountsAsSucceeded,
  USE_PRACTICE_WIDE_INSURANCE_POLICY_LIST,
  type KindCounts,
} from '../CdrHarvestService'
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

describe('nested patient policy harvest', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('keeps the practice-wide insurance-policy list off', () => {
    expect(USE_PRACTICE_WIDE_INSURANCE_POLICY_LIST).toBe(false)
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

  it('fetches policies per yielded patient even when the capture hash is unchanged', async () => {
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
    const result = await (
      service as unknown as {
        harvestKind: (...args: unknown[]) => Promise<{
          nestedPoliciesSucceeded: boolean
          nestedPolicyFailures: number
        }>
      }
    ).harvestKind(
      { id: 10, ehrSystem: 1, ehrPracticeId: '42' } as Org,
      { id: '1', actorUserId: 5 } as CdrIngestionRun,
      client,
      'patient',
      counts,
      'incremental',
      {},
    )

    expect(result.nestedPoliciesSucceeded).toBe(true)
    expect(result.nestedPolicyFailures).toBe(0)
    expect(listInsurancePolicies).toHaveBeenCalledTimes(2)
    expect(listInsurancePolicies).toHaveBeenNthCalledWith(1, { patientEhrId: '1803042' })
    expect(listInsurancePolicies).toHaveBeenNthCalledWith(2, { patientEhrId: '1803043' })
    expect(listInsurancePolicies.mock.calls.some((c) => 'updatedSince' in (c[0] ?? {}))).toBe(
      false,
    )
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
    const details = vi.mocked(appendAuditEvent).mock.calls.map(([, event]) => event.details)
    for (const d of details) {
      expect(d).toEqual({ ehrId: expect.any(String), source: 'harvest' })
    }
  })

  it('continues the patient walk when one policy fetch fails', async () => {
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

    const manager = {
      getRepository: (entity: unknown) => {
        if (entity === CdrPatient) {
          return {
            findOne: vi.fn().mockImplementation(async ({ where }: { where: { ehrId: string } }) => ({
              id: Number(where.ehrId),
              ehrId: where.ehrId,
            })),
            create: (row: object) => row,
            save: vi.fn(async (row: { ehrId?: string }) => ({
              ...row,
              id: Number(row.ehrId),
            })),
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
          create: (row: object) => row,
          save: vi.fn(async (row: object) => row),
        }
      },
    }

    const ds = {
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
      getRepository: () => ({ update: vi.fn() }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })

    const counts = emptyKindCounts()
    const result = await (
      service as unknown as {
        harvestKind: (...args: unknown[]) => Promise<{
          nestedPoliciesSucceeded: boolean
          nestedPolicyFailures: number
        }>
      }
    ).harvestKind(
      { id: 10, ehrSystem: 1, ehrPracticeId: '42' } as Org,
      { id: '1', actorUserId: 5 } as CdrIngestionRun,
      client,
      'patient',
      counts,
      'incremental',
      {},
    )

    expect(result.nestedPoliciesSucceeded).toBe(false)
    expect(result.nestedPolicyFailures).toBe(1)
    expect(listInsurancePolicies).toHaveBeenCalledTimes(2)
    expect(counts.patient.seen).toBe(2)
    expect(counts.patient_policy.created).toBe(1)
    expect(counts.patient_policy.skipped).toBe(1)
  })

  it('holds the patient watermark and records kind_errors once nested failures hit the threshold', () => {
    expect(NESTED_POLICY_FAILURES_FOR_KIND_ERROR).toBe(1)
    expect(patientKindCountsAsSucceeded(0)).toBe(true)
    expect(patientKindCountsAsSucceeded(1)).toBe(false)
  })

  it('does not call the unscoped insurance-policy list during executeHarvest', async () => {
    const listInsurancePolicies = vi.fn(async function* (opts: { patientEhrId?: string }) {
      expect(opts.patientEhrId).toBeDefined()
      expect('updatedSince' in opts).toBe(false)
      yield* []
    })
    const client = {
      listClinics: async function* () {},
      listUsers: async function* () {},
      listStaff: async function* () {},
      listTags: async function* () {},
      listManagedCarePlans: async function* () {},
      listReferralSources: async function* () {},
      listPatients: async function* () {
        yield patientPayload(9)
      },
      listInsurancePolicies,
      listAppointments: async function* () {},
      listDevices: async function* () {},
      listSaleItems: async function* () {},
    }

    const runUpdate = vi.fn()
    const ds = {
      transaction: async (fn: (m: { getRepository: () => unknown }) => Promise<unknown>) =>
        fn({
          getRepository: () => ({
            findOne: vi.fn().mockResolvedValue({ id: 9, ehrId: '9' }),
            findOneBy: vi.fn(),
            create: (row: object) => row,
            save: vi.fn(async (row: object) => ({ ...row, id: 9 })),
            update: vi.fn(),
          }),
        }),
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
      createSunoClient: () => client as never,
    })
    const harvestKind = vi.spyOn(
      service as unknown as { harvestKind: (...args: unknown[]) => Promise<unknown> },
      'harvestKind',
    )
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
      service as unknown as { harvestDeviceKind: () => Promise<void> },
      'harvestDeviceKind',
    ).mockResolvedValue(undefined)
    vi.spyOn(
      service as unknown as { harvestSaleItemKind: () => Promise<{ error?: unknown }> },
      'harvestSaleItemKind',
    ).mockResolvedValue({})

    await (
      service as unknown as {
        executeHarvest: (...args: unknown[]) => Promise<void>
      }
    ).executeHarvest(
      { id: 10, ehrSystem: 1, ehrPracticeId: '42' } as Org,
      { id: 3, harvestState: null } as OrgEhrConnection,
      { id: '1', actorUserId: 5, startedAt: new Date('2026-08-29T00:00:00.000Z') } as CdrIngestionRun,
      'incremental',
    )

    expect(USE_PRACTICE_WIDE_INSURANCE_POLICY_LIST).toBe(false)
    expect(harvestKind.mock.calls.map((c) => c[3])).not.toContain('patient_policy')
    expect(harvestKind.mock.calls.map((c) => c[3])).toContain('patient')
    expect(listInsurancePolicies.mock.calls.some((c) => 'updatedSince' in (c[0] ?? {}))).toBe(
      false,
    )
  })

  it('executeHarvest records patient_policy kind_errors and omits patient from kinds_succeeded', async () => {
    const runUpdate = vi.fn()
    const ds = {
      transaction: async (fn: (m: { getRepository: () => unknown }) => Promise<unknown>) =>
        fn({ getRepository: () => ({ update: runUpdate }) }),
      getRepository: () => ({ update: runUpdate }),
    } as unknown as DataSource

    const service = new CdrHarvestService({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    })
    vi.spyOn(
      service as unknown as { resolveBearerToken: () => Promise<string> },
      'resolveBearerToken',
    ).mockResolvedValue('tok')
    vi.spyOn(
      service as unknown as { createHarvestClient: () => Promise<unknown> },
      'createHarvestClient',
    ).mockResolvedValue({})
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
      service as unknown as { harvestDeviceKind: () => Promise<void> },
      'harvestDeviceKind',
    ).mockResolvedValue(undefined)
    vi.spyOn(
      service as unknown as { harvestSaleItemKind: () => Promise<{ error?: unknown }> },
      'harvestSaleItemKind',
    ).mockResolvedValue({})
    vi.spyOn(
      service as unknown as {
        harvestKind: () => Promise<{
          nestedPoliciesSucceeded: boolean
          nestedPolicyFailures: number
        }>
      },
      'harvestKind',
    ).mockImplementation(async (...args: unknown[]) => {
      const kind = args[3]
      if (kind === 'patient') {
        return { nestedPoliciesSucceeded: false, nestedPolicyFailures: 1 }
      }
      return { nestedPoliciesSucceeded: true, nestedPolicyFailures: 0 }
    })

    await (
      service as unknown as { executeHarvest: (...args: unknown[]) => Promise<void> }
    ).executeHarvest(
      { id: 10, ehrSystem: 1, ehrPracticeId: '42' } as Org,
      { id: 3, harvestState: null } as OrgEhrConnection,
      { id: '1', actorUserId: 5, startedAt: new Date('2026-08-29T00:00:00.000Z') } as CdrIngestionRun,
      'incremental',
    )

    const summary = runUpdate.mock.calls
      .map((c) => c[1] as { errorsSummary?: { kind_errors?: unknown; kinds_succeeded?: string[] } })
      .find((patch) => patch.errorsSummary != null)?.errorsSummary
    expect(summary?.kind_errors).toEqual([
      { kind: 'patient_policy', error: '1 nested insurance-policy fetch(es) failed' },
    ])
    expect(summary?.kinds_succeeded).not.toContain('patient')
    expect(summary?.kinds_succeeded).not.toContain('patient_policy')
  })
})
