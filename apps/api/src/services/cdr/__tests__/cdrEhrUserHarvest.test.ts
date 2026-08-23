import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrEhrUser } from '../../../entities/CdrEhrUser'
import { CdrHarvestService } from '../CdrHarvestService'

function makeService(dataSource: DataSource): CdrHarvestService {
  return new CdrHarvestService({
    dataSource,
    encryptedFields: {} as never,
    platformSettings: {
      getSunoClientOptions: async () => ({
        baseUrl: 'https://prod.suno.tech',
        maxRetries: 5,
        maxRateLimitRetries: 12,
        pageDelayMs: 1000,
      }),
      getEffective: async () => ({}),
      replaceAll: async () => ({ changes: {} }),
      clearAll: async () => ({ changes: {} }),
      clearCache: () => {},
    } as never,
  })
}

describe('CdrHarvestService upsertFact ehr user provider override', () => {
  it('preserves isProvider when isProviderOverridden is true', async () => {
    const existing: CdrEhrUser = {
      id: 1,
      orgId: 1,
      slug: 'staff-1',
      sourceCaptureId: '1',
      ehrSystem: 1,
      ehrId: '99',
      givenName: 'Pat',
      familyName: 'Provider',
      fullName: 'Pat Provider',
      email: 'pat@example.com',
      phone: null,
      title: null,
      credentials: null,
      roleCode: 'staff',
      isProvider: true,
      isProviderOverridden: true,
      ehrUpdatedAt: null,
      ehrCreatedAt: null,
      deactivatedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      org: {} as never,
      sourceCapture: {} as never,
      setSlugIfEmpty: () => {},
    }

    const save = vi.fn(async (row: CdrEhrUser) => row)
    const repo = {
      findOne: vi.fn(async () => existing),
      save,
      create: vi.fn(),
    }
    const manager = { getRepository: vi.fn(() => repo) }

    const service = makeService({ manager } as unknown as DataSource)
    const upsertFact = (
      service as unknown as {
        upsertFact: (
          m: typeof manager,
          entity: typeof CdrEhrUser,
          orgId: number,
          ehrSystem: number,
          partial: Partial<CdrEhrUser>,
          captureId: string,
        ) => Promise<{ isNew: boolean; id: number | null }>
      }
    ).upsertFact.bind(service)

    await upsertFact(manager, CdrEhrUser, 1, 1, { ehrId: '99', isProvider: false }, 'cap-1')

    expect(existing.isProvider).toBe(true)
    expect(save).toHaveBeenCalled()
  })
})
