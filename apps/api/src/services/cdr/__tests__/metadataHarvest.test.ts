import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { SunoClient } from '../../../cdr/adapters/suno/SunoClient'
import type { Org } from '../../../entities/Org'
import type { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { CdrHarvestService } from '../CdrHarvestService'
import { LostOrgIngestLeaseError } from '../orgIngestLease'

function makeService(dataSource: DataSource): CdrHarvestService {
  return new CdrHarvestService({
    dataSource,
    encryptedFields: {} as never,
    platformSettings: {
      getSunoClientOptions: async () => ({
        baseUrl: 'https://prod.suno.tech',
        maxRetries: 0,
        maxRateLimitRetries: 0,
        pageDelayMs: 0,
      }),
      getEffective: async () => ({}),
      replaceAll: async () => ({ changes: {} }),
      clearAll: async () => ({ changes: {} }),
      clearCache: () => {},
    } as never,
  })
}

function spyClient(): SunoClient & {
  listPatients: ReturnType<typeof vi.fn>
  listDevices: ReturnType<typeof vi.fn>
  listSaleItems: ReturnType<typeof vi.fn>
  listAppointments: ReturnType<typeof vi.fn>
  listTags: ReturnType<typeof vi.fn>
  listManagedCarePlans: ReturnType<typeof vi.fn>
  listReferralSources: ReturnType<typeof vi.fn>
  listClinics: ReturnType<typeof vi.fn>
  listUsers: ReturnType<typeof vi.fn>
} {
  const empty = async function* () {}
  return {
    listPatients: vi.fn(empty),
    listDevices: vi.fn(empty),
    listSaleItems: vi.fn(empty),
    listAppointments: vi.fn(empty),
    listTags: vi.fn(empty),
    listManagedCarePlans: vi.fn(empty),
    listReferralSources: vi.fn(empty),
    listClinics: vi.fn(empty),
    listUsers: vi.fn(empty),
    listAppointmentTypesForClinic: vi.fn(async () => []),
  } as never
}

describe('CdrHarvestService iteratorForKind metadata', () => {
  it('calls the matching SunoClient list for tag, plan, and referral', async () => {
    const service = makeService({} as DataSource)
    const client = spyClient()
    const iteratorForKind = (
      service as unknown as {
        iteratorForKind: (
          c: SunoClient,
          kind: 'tag' | 'managed_care_plan' | 'referral_source',
        ) => AsyncIterable<unknown>
      }
    ).iteratorForKind.bind(service)

    for await (const _ of iteratorForKind(client, 'tag')) {
      break
    }
    for await (const _ of iteratorForKind(client, 'managed_care_plan')) {
      break
    }
    for await (const _ of iteratorForKind(client, 'referral_source')) {
      break
    }
    expect(client.listTags).toHaveBeenCalledOnce()
    expect(client.listManagedCarePlans).toHaveBeenCalledOnce()
    expect(client.listReferralSources).toHaveBeenCalledOnce()
    expect(client.listPatients).not.toHaveBeenCalled()
  })
})

describe('CdrHarvestService executeHarvest metadata profile', () => {
  it('does not call patient/visit/device/sale-item lists and leaves lastSync and patient watermarks', async () => {
    const client = spyClient()
    const connectionUpdates: object[] = []
    const lastSyncAt = new Date('2026-01-01T00:00:00.000Z')
    const harvestState = {
      incremental: {
        patient: { updatedThrough: '2026-04-01T00:00:00.000Z' },
        visit: { updatedThrough: '2026-04-01T00:00:00.000Z' },
        device: { updatedThrough: '2026-04-01T00:00:00.000Z' },
        line_item: { updatedThrough: '2026-04-01T00:00:00.000Z' },
      },
    }
    const dataSource = {
      getRepository: vi.fn(() => ({
        update: vi.fn(async (_id: unknown, patch: object) => {
          connectionUpdates.push(patch)
        }),
      })),
      transaction: vi.fn(async (fn: (m: { getRepository: () => { update: ReturnType<typeof vi.fn> } }) => Promise<void>) => {
        const manager = {
          getRepository: () => ({
            update: vi.fn(async (_id: unknown, patch: object) => {
              connectionUpdates.push(patch)
            }),
          }),
        }
        await fn(manager)
      }),
    } as unknown as DataSource

    const service = makeService(dataSource)
    vi.spyOn(
      service as unknown as { resolveBearerToken: () => Promise<string> },
      'resolveBearerToken',
    ).mockResolvedValue('token')
    vi.spyOn(
      service as unknown as { createHarvestClient: () => Promise<SunoClient> },
      'createHarvestClient',
    ).mockResolvedValue(client)
    vi.spyOn(
      service as unknown as {
        harvestKind: (
          org: Org,
          run: CdrIngestionRun,
          c: SunoClient,
          kind: string,
        ) => Promise<{ nestedPolicyFailedPatientEhrIds: string[] }>
      },
      'harvestKind',
    ).mockImplementation(async (_org: Org, _run: CdrIngestionRun, c: SunoClient, kind: string) => {
      const iter = (
        service as unknown as {
          iteratorForKind: (client: SunoClient, k: string) => AsyncIterable<unknown>
        }
      ).iteratorForKind(c, kind)
      for await (const _ of iter) {
        break
      }
      return { nestedPolicyFailedPatientEhrIds: [] }
    })
    vi.spyOn(
      service as unknown as { harvestAppointmentTypeKind: () => Promise<void> },
      'harvestAppointmentTypeKind',
    ).mockResolvedValue(undefined)

    const org = { id: 1, ehrSystem: 1, ehrPracticeId: 'p' } as Org
    const connection = {
      id: 9,
      harvestState,
      lastSyncAt,
      lastSyncStatus: 'succeeded',
    } as unknown as OrgEhrConnection
    const run = {
      id: '1',
      slug: 'runslug123456789012345678',
      startedAt: new Date('2026-08-31T12:00:00.000Z'),
      actorUserId: 1,
    } as CdrIngestionRun

    await (
      service as unknown as {
        executeHarvest: (
          o: Org,
          c: OrgEhrConnection,
          r: CdrIngestionRun,
          mode: 'full',
          profile: 'metadata',
        ) => Promise<void>
      }
    ).executeHarvest(org, connection, run, 'full', 'metadata')

    expect(client.listPatients).not.toHaveBeenCalled()
    expect(client.listAppointments).not.toHaveBeenCalled()
    expect(client.listDevices).not.toHaveBeenCalled()
    expect(client.listSaleItems).not.toHaveBeenCalled()
    expect(client.listTags).toHaveBeenCalled()
    expect(client.listManagedCarePlans).toHaveBeenCalled()
    expect(client.listReferralSources).toHaveBeenCalled()

    const connectionPatch = connectionUpdates.find(
      (p) => 'harvestState' in p || 'metadataHydratedAt' in p,
    ) as { lastSyncAt?: Date; harvestState?: { incremental?: { patient?: { updatedThrough?: string } } }; metadataHydratedAt?: Date }
    expect(connectionPatch?.lastSyncAt).toBeUndefined()
    expect(connectionPatch?.metadataHydratedAt).toBeInstanceOf(Date)
    expect(connectionPatch?.harvestState?.incremental?.patient?.updatedThrough).toBe(
      '2026-04-01T00:00:00.000Z',
    )
    expect(
      (connectionPatch?.harvestState as { policyListSource?: string } | undefined)
        ?.policyListSource,
    ).toBeUndefined()
  })

  it('sets metadataHydratedAt on a prefix-completed partial run', async () => {
    const connectionUpdates: object[] = []
    const dataSource = {
      getRepository: vi.fn(() => ({ update: vi.fn() })),
      transaction: vi.fn(async (fn: (m: { getRepository: () => { update: ReturnType<typeof vi.fn> } }) => Promise<void>) => {
        await fn({
          getRepository: () => ({
            update: vi.fn(async (_id: unknown, patch: object) => {
              connectionUpdates.push(patch)
            }),
          }),
        })
      }),
    } as unknown as DataSource
    const service = makeService(dataSource)
    vi.spyOn(
      service as unknown as { resolveBearerToken: () => Promise<string> },
      'resolveBearerToken',
    ).mockResolvedValue('token')
    vi.spyOn(
      service as unknown as { createHarvestClient: () => Promise<SunoClient> },
      'createHarvestClient',
    ).mockResolvedValue(spyClient())
    vi.spyOn(
      service as unknown as { harvestAppointmentTypeKind: () => Promise<void> },
      'harvestAppointmentTypeKind',
    ).mockResolvedValue(undefined)
    let calls = 0
    vi.spyOn(
      service as unknown as { harvestKind: () => Promise<{ nestedPolicyFailedPatientEhrIds: string[] }> },
      'harvestKind',
    ).mockImplementation(async () => {
      calls++
      if (calls === 3) throw new Error('tag list failed')
      return { nestedPolicyFailedPatientEhrIds: [] }
    })

    await (
      service as unknown as {
        executeHarvest: (
          o: Org,
          c: OrgEhrConnection,
          r: CdrIngestionRun,
          mode: 'full',
          profile: 'metadata',
        ) => Promise<void>
      }
    ).executeHarvest(
      { id: 1, ehrSystem: 1, ehrPracticeId: 'p' } as Org,
      { id: 9, harvestState: {} } as unknown as OrgEhrConnection,
      { id: '1', startedAt: new Date(), actorUserId: 1 } as CdrIngestionRun,
      'full',
      'metadata',
    )

    const connectionPatch = connectionUpdates.find((p) => 'metadataHydratedAt' in p) as {
      metadataHydratedAt?: Date
    }
    expect(connectionPatch?.metadataHydratedAt).toBeInstanceOf(Date)
  })

  it('does not set metadataHydratedAt when a lost lease interrupts before the prefix finishes', async () => {
    const connectionUpdates: object[] = []
    const runUpdates: object[] = []
    const dataSource = {
      getRepository: vi.fn((entity: { name?: string }) => ({
        update: vi.fn(async (_id: unknown, patch: object) => {
          if (entity.name === 'OrgEhrConnection') connectionUpdates.push(patch)
          else runUpdates.push(patch)
        }),
      })),
      transaction: vi.fn(),
    } as unknown as DataSource
    const service = makeService(dataSource)
    vi.spyOn(
      service as unknown as { resolveBearerToken: () => Promise<string> },
      'resolveBearerToken',
    ).mockResolvedValue('token')
    vi.spyOn(
      service as unknown as { createHarvestClient: () => Promise<SunoClient> },
      'createHarvestClient',
    ).mockResolvedValue(spyClient())
    vi.spyOn(
      service as unknown as { harvestKind: () => Promise<{ nestedPolicyFailedPatientEhrIds: string[] }> },
      'harvestKind',
    ).mockRejectedValue(new LostOrgIngestLeaseError(1, 'holder-1'))

    await expect(
      (
        service as unknown as {
          executeHarvest: (
            o: Org,
            c: OrgEhrConnection,
            r: CdrIngestionRun,
            mode: 'full',
            profile: 'metadata',
          ) => Promise<void>
        }
      ).executeHarvest(
        { id: 1, ehrSystem: 1, ehrPracticeId: 'p' } as Org,
        { id: 9, harvestState: {} } as unknown as OrgEhrConnection,
        { id: '1', startedAt: new Date(), actorUserId: 1 } as CdrIngestionRun,
        'full',
        'metadata',
      ),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)

    expect(connectionUpdates.some((p) => 'metadataHydratedAt' in p)).toBe(false)
  })

  it('sets metadataHydratedAt on a successful profile=all harvest', async () => {
    const connectionUpdates: object[] = []
    const dataSource = {
      getRepository: vi.fn(() => ({ update: vi.fn() })),
      transaction: vi.fn(async (fn: (m: { getRepository: () => { update: ReturnType<typeof vi.fn> } }) => Promise<void>) => {
        await fn({
          getRepository: () => ({
            update: vi.fn(async (_id: unknown, patch: object) => {
              connectionUpdates.push(patch)
            }),
          }),
        })
      }),
    } as unknown as DataSource
    const service = makeService(dataSource)
    vi.spyOn(
      service as unknown as { resolveBearerToken: () => Promise<string> },
      'resolveBearerToken',
    ).mockResolvedValue('token')
    vi.spyOn(
      service as unknown as { createHarvestClient: () => Promise<SunoClient> },
      'createHarvestClient',
    ).mockResolvedValue(spyClient())
    vi.spyOn(
      service as unknown as { harvestAppointmentTypeKind: () => Promise<void> },
      'harvestAppointmentTypeKind',
    ).mockResolvedValue(undefined)
    vi.spyOn(
      service as unknown as { harvestVisitKind: () => Promise<{ windows: unknown[]; error?: unknown }> },
      'harvestVisitKind',
    ).mockResolvedValue({ windows: [] })
    vi.spyOn(
      service as unknown as { harvestDeviceKind: () => Promise<void> },
      'harvestDeviceKind',
    ).mockResolvedValue(undefined)
    vi.spyOn(
      service as unknown as { harvestSaleItemKind: () => Promise<{ error?: unknown }> },
      'harvestSaleItemKind',
    ).mockResolvedValue({})
    vi.spyOn(
      service as unknown as { harvestKind: () => Promise<{ nestedPolicyFailedPatientEhrIds: string[] }> },
      'harvestKind',
    ).mockResolvedValue({ nestedPolicyFailedPatientEhrIds: [] })

    await (
      service as unknown as {
        executeHarvest: (
          o: Org,
          c: OrgEhrConnection,
          r: CdrIngestionRun,
          mode: 'full',
          profile: 'all',
        ) => Promise<void>
      }
    ).executeHarvest(
      { id: 1, ehrSystem: 1, ehrPracticeId: 'p' } as Org,
      { id: 9, harvestState: {} } as unknown as OrgEhrConnection,
      { id: '1', startedAt: new Date(), actorUserId: 1 } as CdrIngestionRun,
      'full',
      'all',
    )

    const connectionPatch = connectionUpdates.find((p) => 'metadataHydratedAt' in p) as {
      metadataHydratedAt?: Date
      lastSyncAt?: Date
    }
    expect(connectionPatch?.metadataHydratedAt).toBeInstanceOf(Date)
    expect(connectionPatch?.lastSyncAt).toBeInstanceOf(Date)
  })
})
