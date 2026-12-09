import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import type { DataSource } from 'typeorm'
import type { HarvestState, IncrementalHarvestKind } from '@quiver/types'
import { CdrLineItem } from '../../../entities/CdrLineItem'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrPatientDevice } from '../../../entities/CdrPatientDevice'
import { CdrVisit } from '../../../entities/CdrVisit'
import { projectCdrPatientDeviceFromSunoV1 } from '../../../cdr/adapters/suno/sunoDeviceProjections'
import {
  CdrHarvestService,
  HARVEST_ORDER,
  METADATA_HARVEST_ORDER,
  type KindCounts,
} from '../CdrHarvestService'
import type { Location } from '../../../entities/Location'
import type { LocationEhrLink } from '../../../entities/LocationEhrLink'
import type { Org } from '../../../entities/Org'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { SunoServerError, type SunoClient } from '../../../cdr/adapters/suno/SunoClient'
import type { SunoClinicProjection } from '../../../cdr/adapters/suno/sunoClinicProjections'
import { getIncrementalUpdatedThrough, mergeIncrementalState } from '../harvestState'
import * as appointmentHarvestWindows from '../appointmentHarvestWindows'

type UpsertResult = {
  location: Location
  link: LocationEhrLink
  isNew: boolean
  deactivationTransition: boolean
}
type UpsertFn = (
  m: { getRepository: (entity: { name?: string }) => unknown },
  orgId: number,
  ehrSystem: number,
  partial: SunoClinicProjection,
  captureId: string,
) => Promise<UpsertResult>

type HarvestSaleItemKindFn = (
  org: Org,
  run: CdrIngestionRun,
  client: SunoClient,
  counts: KindCounts,
  mode: 'incremental' | 'full',
  harvestState: HarvestState,
) => Promise<{ error?: unknown; skipped?: boolean }>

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

function withSaleItemRemapGate(dataSource: Partial<DataSource> = {}): DataSource {
  return {
    getRepository: (entity: { name?: string }) => {
      if (entity.name === 'OrgEhrConnection') {
        return {
          findOne: async () => ({ billingIdsRemappedAt: new Date('2026-09-09T00:00:00.000Z') }),
        }
      }
      return { count: async () => 0 }
    },
    ...dataSource,
  } as DataSource
}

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

function makeServiceDefault(): CdrHarvestService {
  return makeService({} as DataSource)
}

function baseClinicPartial(overrides: Partial<SunoClinicProjection> = {}): SunoClinicProjection {
  return {
    ehrId: '42',
    ehrName: 'Main',
    ehrUpdatedAt: null,
    ehrCreatedAt: null,
    name: 'Main',
    addressLine1: null,
    addressLine2: null,
    city: null,
    state: null,
    country: 'US',
    postalCode: null,
    phone: null,
    phoneExt: null,
    phoneType: null,
    email: null,
    ...overrides,
  }
}

function makeDualRepoManager(opts: {
  existingLink?: LocationEhrLink | null
  existingLinks?: LocationEhrLink[]
  existingLocation?: Location | null
}) {
  const existingLinks = opts.existingLinks ?? (opts.existingLink != null ? [opts.existingLink] : [])
  const linkFindOne = vi.fn().mockResolvedValue(existingLinks[0] ?? null)
  const linkFind = vi.fn().mockResolvedValue(existingLinks)
  const linkCreate = vi.fn((row: object) => row)
  const linkSave = vi.fn(async (row: LocationEhrLink) => ({
    ...row,
    id: row.id ?? 7,
    slug: row.slug ?? 'linkslug12345678901234567',
  }))

  const locationFindOneByOrFail = vi.fn().mockResolvedValue(
    opts.existingLocation ?? {
      id: 5,
      name: 'Operator Name',
      type: 'physical',
      slug: 'locslug123456789012345678',
    },
  )
  const locationCreate = vi.fn((row: object) => row)
  const locationSave = vi.fn(async (row: Location) => ({
    ...row,
    id: 99,
    slug: 'locslug123456789012345678',
  }))

  const manager = {
    getRepository: (entity: { name?: string }) => {
      if (entity.name === 'LocationEhrLink') {
        return { findOne: linkFindOne, find: linkFind, create: linkCreate, save: linkSave }
      }
      if (entity.name === 'Location') {
        return {
          findOneByOrFail: locationFindOneByOrFail,
          create: locationCreate,
          save: locationSave,
        }
      }
      return { findOne: vi.fn(), create: vi.fn(), save: vi.fn() }
    },
  }

  return {
    manager,
    linkFindOne,
    linkFind,
    linkCreate,
    linkSave,
    locationCreate,
    locationSave,
    locationFindOneByOrFail,
  }
}

const SALE_ITEM_PAYLOAD = {
  id: 12345,
  sale: 6789,
  description: 'Service A',
  quantity: '1.00',
  price: '100.00',
  total: '100.00',
  updated_at: '2026-06-01T12:00:00.000Z',
}

function mockSingleSaleItemWindow(): void {
  vi.spyOn(appointmentHarvestWindows, 'computeAppointmentRangeWindows').mockReturnValue([
    {
      fromMoment: new Date('2024-01-01T00:00:00.000Z'),
      toMoment: new Date('2024-12-31T00:00:00.000Z'),
      phase: 'range',
    },
  ])
}

function callHarvestSaleItemKind(
  service: CdrHarvestService,
  params: {
    org?: Partial<Org>
    run?: Partial<CdrIngestionRun>
    client: SunoClient
    counts?: KindCounts
    mode?: 'incremental' | 'full'
    harvestState?: HarvestState
  },
): Promise<{ error?: unknown; skipped?: boolean }> {
  const org = {
    id: 10,
    ehrSystem: 1,
    ehrPracticeId: '42',
    ...(params.org ?? {}),
  } as Org
  const run = {
    id: '1',
    slug: 'runslug123456789012345678',
    orgId: 10,
    actorUserId: 5,
    startedAt: new Date('2026-06-06T12:00:00.000Z'),
    ...(params.run ?? {}),
  } as CdrIngestionRun
  return (service as unknown as { harvestSaleItemKind: HarvestSaleItemKindFn }).harvestSaleItemKind(
    org,
    run,
    params.client,
    params.counts ?? emptyKindCounts(),
    params.mode ?? 'incremental',
    params.harvestState ?? {},
  )
}

describe('CdrHarvestService HARVEST_ORDER', () => {
  it('places metadata kinds before patient and excludes patient-scale kinds from the prefix', () => {
    expect(new Set(METADATA_HARVEST_ORDER)).toEqual(
      new Set([
        'clinic',
        'ehr_user',
        'appointment_type',
        'tag',
        'managed_care_plan',
        'referral_source',
      ]),
    )
    expect((METADATA_HARVEST_ORDER as readonly string[]).includes('patient')).toBe(false)
    expect((METADATA_HARVEST_ORDER as readonly string[]).includes('visit')).toBe(false)
    expect(HARVEST_ORDER.indexOf('tag')).toBeLessThan(HARVEST_ORDER.indexOf('patient'))
  })

  it('is the runner set with metadata before patient and patient before visit/device/line_item', () => {
    expect(new Set(HARVEST_ORDER)).toEqual(
      new Set([
        'clinic',
        'ehr_user',
        'appointment_type',
        'tag',
        'managed_care_plan',
        'referral_source',
        'patient',
        'patient_policy',
        'visit',
        'device',
        'line_item',
        'intake_submission',
      ]),
    )
    expect(HARVEST_ORDER).not.toContain('hearing_aid')
    expect(HARVEST_ORDER).not.toContain('noah_clinical')
    expect(HARVEST_ORDER.indexOf('patient')).toBeLessThan(HARVEST_ORDER.indexOf('visit'))
    expect(HARVEST_ORDER.indexOf('patient')).toBeLessThan(HARVEST_ORDER.indexOf('device'))
    expect(HARVEST_ORDER.indexOf('patient')).toBeLessThan(HARVEST_ORDER.indexOf('line_item'))
    expect(HARVEST_ORDER.indexOf('visit')).toBeLessThan(HARVEST_ORDER.indexOf('intake_submission'))
  })
})

describe('CdrHarvestService upsertHarvestLocation', () => {
  it('creates Location + link and seeds descriptive fields on insert', async () => {
    const { manager, locationCreate, linkCreate } = makeDualRepoManager({})

    const result = await (
      makeServiceDefault() as unknown as { upsertHarvestLocation: UpsertFn }
    ).upsertHarvestLocation(manager, 1, 1, baseClinicPartial({ country: 'US' }), '100')

    expect(result.isNew).toBe(true)
    expect(result.deactivationTransition).toBe(false)
    expect(locationCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'physical',
        name: 'Main',
        country: 'US',
        phoneExt: null,
        deactivatedAt: null,
      }),
    )
    expect(linkCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        ehrId: '42',
        ehrSystem: 1,
        sourceCaptureId: '100',
        locationId: 99,
      }),
    )
  })

  it('first insert of an already-inactive clinic creates a deactivated Location', async () => {
    const { manager, locationCreate } = makeDualRepoManager({})
    const closedAt = new Date('2024-01-01T00:00:00.000Z')
    const result = await (
      makeServiceDefault() as unknown as { upsertHarvestLocation: UpsertFn }
    ).upsertHarvestLocation(manager, 1, 1, baseClinicPartial({ ehrDeactivatedAt: closedAt }), '100')
    expect(result.isNew).toBe(true)
    expect(locationCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        deactivatedAt: closedAt,
      }),
    )
  })

  it('updates link snapshot but preserves operator-owned Location fields on re-harvest', async () => {
    const existingLink = {
      id: 7,
      orgId: 1,
      locationId: 5,
      ehrSystem: 1,
      ehrId: '42',
      slug: 'linkslug12345678901234567',
      deactivatedAt: null,
      ehrName: 'Old',
    } as LocationEhrLink
    const existingLocation = {
      id: 5,
      name: 'Operator Renamed Clinic',
      type: 'virtual',
      slug: 'locslug123456789012345678',
      addressLine1: '1 Operator St',
    } as Location

    const { manager, locationCreate, locationSave, linkSave } = makeDualRepoManager({
      existingLink,
      existingLocation,
    })

    const result = await (
      makeServiceDefault() as unknown as { upsertHarvestLocation: UpsertFn }
    ).upsertHarvestLocation(
      manager,
      1,
      1,
      baseClinicPartial({ name: 'EHR Updated Name', ehrName: 'EHR Updated Name' }),
      '100',
    )

    expect(result.isNew).toBe(false)
    expect(result.deactivationTransition).toBe(false)
    expect(locationCreate).not.toHaveBeenCalled()
    expect(locationSave).not.toHaveBeenCalled()
    expect(result.location.name).toBe('Operator Renamed Clinic')
    expect(linkSave).toHaveBeenCalledWith(
      expect.objectContaining({
        ehrName: 'EHR Updated Name',
        sourceCaptureId: '100',
      }),
    )
  })

  it('flags deactivationTransition when an active link becomes inactive', async () => {
    const existingLink = {
      id: 7,
      orgId: 1,
      locationId: 5,
      ehrSystem: 1,
      ehrId: '42',
      slug: 'linkslug12345678901234567',
      deactivatedAt: null,
    } as LocationEhrLink
    const { manager } = makeDualRepoManager({ existingLink })

    const result = await (
      makeServiceDefault() as unknown as { upsertHarvestLocation: UpsertFn }
    ).upsertHarvestLocation(
      manager,
      1,
      1,
      baseClinicPartial({
        ehrDeactivatedAt: new Date('2024-06-01T00:00:00.000Z'),
      }),
      '100',
    )

    expect(result.isNew).toBe(false)
    expect(result.deactivationTransition).toBe(true)
  })

  it('does not flag deactivationTransition when the link was already inactive', async () => {
    const existingLink = {
      id: 7,
      orgId: 1,
      locationId: 5,
      ehrSystem: 1,
      ehrId: '42',
      slug: 'linkslug12345678901234567',
      deactivatedAt: new Date('2024-01-01T00:00:00.000Z'),
    } as LocationEhrLink
    const { manager } = makeDualRepoManager({ existingLink })

    const result = await (
      makeServiceDefault() as unknown as { upsertHarvestLocation: UpsertFn }
    ).upsertHarvestLocation(
      manager,
      1,
      1,
      baseClinicPartial({
        ehrDeactivatedAt: new Date('2024-06-01T00:00:00.000Z'),
      }),
      '100',
    )

    expect(result.deactivationTransition).toBe(false)
  })

  it('does not create another Location when several links already share the clinic id', async () => {
    const primary = {
      id: 7,
      orgId: 1,
      locationId: 5,
      ehrSystem: 1,
      ehrId: '42',
      slug: 'linkprimary1234567890123',
      deactivatedAt: null,
      isCdrPrimary: true,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    } as LocationEhrLink
    const extra = {
      id: 8,
      orgId: 1,
      locationId: 11,
      ehrSystem: 1,
      ehrId: '42',
      slug: 'linkextra123456789012345',
      deactivatedAt: null,
      isCdrPrimary: false,
      createdAt: new Date('2026-02-01T00:00:00.000Z'),
    } as LocationEhrLink
    const { manager, locationCreate, linkCreate, linkSave } = makeDualRepoManager({
      existingLinks: [primary, extra],
      existingLocation: {
        id: 5,
        name: 'Primary site',
        type: 'physical',
        slug: 'locslug123456789012345678',
      } as Location,
    })

    const result = await (
      makeServiceDefault() as unknown as { upsertHarvestLocation: UpsertFn }
    ).upsertHarvestLocation(manager, 1, 1, baseClinicPartial({ ehrName: 'Updated' }), '100')

    expect(result.isNew).toBe(false)
    expect(locationCreate).not.toHaveBeenCalled()
    expect(linkCreate).not.toHaveBeenCalled()
    expect(linkSave).toHaveBeenCalledTimes(2)
    expect(result.link.id).toBe(7)
    expect(result.location.id).toBe(5)
  })
})

type UpsertFactFn = (
  manager: { getRepository: (entity: { name?: string }) => unknown },
  entity: unknown,
  orgId: number,
  ehrSystem: number,
  partial: Record<string, unknown>,
  captureId: string,
  options?: { channel?: 'api' | 'csv' | 'ui_report'; onMissingT?: 'fail-loud' | 'skip' },
) => Promise<{ isNew: boolean; id: string | number | null }>

function makeFactRepo(existing: Record<string, unknown> | null) {
  const save = vi.fn(async (row: object) => ({ id: existing?.id ?? 'new1', ...row }))
  const create = vi.fn((row: object) => row)
  const findOne = vi.fn(async () => existing)
  const update = vi.fn(async (_criteria: unknown, patch: Record<string, unknown>) => {
    if (existing != null) Object.assign(existing, patch)
    return save(existing ?? patch)
  })
  return {
    save,
    create,
    findOne,
    update,
    manager: { getRepository: () => ({ findOne, create, save, update }) },
  }
}

describe('CdrHarvestService upsertFact equal-trust', () => {
  it('API cannot clear an injected csv-owned line-item field', async () => {
    const existing = {
      id: 'line1',
      ehrId: '12345',
      serialNumber: 'SN-KEEP',
      deactivatedAt: new Date('2026-02-01T00:00:00.000Z'),
      sharedFieldsSourceUpdatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }
    const { manager, save } = makeFactRepo(existing)
    const service = makeServiceDefault() as unknown as { upsertFact: UpsertFactFn }

    await service.upsertFact(
      manager,
      CdrLineItem,
      1,
      1,
      {
        ehrId: '12345',
        serialNumber: null,
        deactivatedAt: null,
        description: 'from-api',
        ehrUpdatedAt: new Date('2026-06-01T00:00:00.000Z'),
      },
      'cap1',
    )

    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        serialNumber: 'SN-KEEP',
        deactivatedAt: null,
        description: 'from-api',
      }),
    )
  })

  it('API cannot clear a populated visit csv-owned column', async () => {
    const existing = {
      id: 'visit1',
      ehrId: '9001',
      outcome: 'Converted',
      companionName: 'Ada',
      sharedFieldsSourceUpdatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }
    const { manager, save } = makeFactRepo(existing)
    const service = makeServiceDefault() as unknown as { upsertFact: UpsertFactFn }

    await service.upsertFact(
      manager,
      CdrVisit,
      1,
      1,
      {
        ehrId: '9001',
        outcome: null,
        companionName: null,
        status: 'completed',
        ehrUpdatedAt: new Date('2026-06-01T00:00:00.000Z'),
      },
      'cap1',
    )

    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'Converted',
        companionName: 'Ada',
        status: 'completed',
      }),
    )
  })

  it('API patient payload without deactivatedAt does not clear a feed tombstone', async () => {
    const existing = {
      id: 7,
      ehrId: '522376',
      givenName: 'Ada',
      deactivatedAt: new Date('2026-09-07T04:01:55.000Z'),
      sharedFieldsSourceUpdatedAt: new Date('2026-09-07T04:01:55.000Z'),
    }
    const { manager, save } = makeFactRepo(existing)
    const service = makeServiceDefault() as unknown as { upsertFact: UpsertFactFn }
    const incoming = {
      ehrId: '522376',
      givenName: 'Ada',
      ehrUpdatedAt: new Date('2026-09-08T00:00:00.000Z'),
    }
    expect('deactivatedAt' in incoming).toBe(false)

    await service.upsertFact(manager, CdrPatient, 1, 1, incoming, 'cap1')

    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        deactivatedAt: existing.deactivatedAt,
        givenName: 'Ada',
      }),
    )
  })

  it('API device harvest does not clear CSV-owned unique columns or an existing deactivatedAt', async () => {
    const existing = {
      id: 9,
      ehrId: '452560',
      hasSale: true,
      isInUse: true,
      isActive: false,
      discardedAt: new Date('2026-09-01T00:00:00.000Z'),
      invoiceId: 'inv1',
      lineItemId: 'line1',
      serialNumber: null as string | null,
      deactivatedAt: new Date('2025-01-01T00:00:00.000Z'),
    }
    const { manager, save } = makeFactRepo(existing)
    const service = makeServiceDefault() as unknown as { upsertFact: UpsertFactFn }
    const incoming = {
      ...projectCdrPatientDeviceFromSunoV1({
        id: 452560,
        serial_number: 'S1',
        is_active: false,
      }),
      hasSale: false,
      isInUse: false,
      discardedAt: null,
      invoiceId: 'wipe',
    }
    expect(incoming).not.toHaveProperty('deactivatedAt')

    await service.upsertFact(manager, CdrPatientDevice, 1, 1, incoming, 'cap-api')

    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        hasSale: true,
        isInUse: true,
        isActive: false,
        discardedAt: existing.discardedAt,
        invoiceId: 'inv1',
        lineItemId: 'line1',
        serialNumber: 'S1',
        deactivatedAt: existing.deactivatedAt,
        sourceCaptureId: 'cap-api',
      }),
    )
  })

  it('always applies line-item invoiceId attached after projection', async () => {
    const existing = {
      id: 'line1',
      ehrId: '12345',
      invoiceId: 'old-inv',
      description: 'keep',
    }
    const { manager, save } = makeFactRepo(existing)
    const service = makeServiceDefault() as unknown as { upsertFact: UpsertFactFn }

    await service.upsertFact(
      manager,
      CdrLineItem,
      1,
      1,
      {
        ehrId: '12345',
        invoiceId: 'inv-new',
        description: 'from-api',
        ehrUpdatedAt: new Date('2026-06-01T00:00:00.000Z'),
      },
      'cap1',
    )

    expect(save).toHaveBeenCalledWith(expect.objectContaining({ invoiceId: 'inv-new' }))
  })

  it('always applies visit patientId; fill-null keeps locationId', async () => {
    const existing = {
      id: 'v1',
      ehrId: 'appt1',
      patientId: 1,
      locationId: 9,
      appointmentTypeId: 3,
    }
    const { manager, save } = makeFactRepo(existing)
    const service = makeServiceDefault() as unknown as { upsertFact: UpsertFactFn }

    await service.upsertFact(
      manager,
      CdrVisit,
      1,
      1,
      {
        ehrId: 'appt1',
        patientId: 2,
        locationId: null,
        appointmentTypeId: null,
        ehrUpdatedAt: new Date('2026-06-01T00:00:00.000Z'),
      },
      'cap1',
    )

    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        patientId: 2,
        locationId: 9,
        appointmentTypeId: 3,
      }),
    )
  })

  it('list/detail missing T throws; embedded hydrate skip does not throw', async () => {
    const { manager } = makeFactRepo(null)
    const service = makeServiceDefault() as unknown as { upsertFact: UpsertFactFn }

    await expect(
      service.upsertFact(manager, CdrPatient, 1, 1, { ehrId: 'p1', givenName: 'Ada' }, 'cap1'),
    ).rejects.toThrow(/missing record stamp T/)

    await expect(
      service.upsertFact(manager, CdrPatient, 1, 1, { ehrId: 'p1', givenName: 'Ada' }, 'cap1', {
        channel: 'api',
        onMissingT: 'skip',
      }),
    ).resolves.toEqual({ isNew: false, id: null })
  })
})

type ProjectFactRowFn = (
  manager: { getRepository: (entity: { name?: string }) => unknown },
  org: Org,
  run: CdrIngestionRun,
  kind: string,
  payload: unknown,
  captureId: string,
  wasNew: boolean,
) => Promise<string | boolean>

const HARVEST_ORG = { id: 10, ehrSystem: 1, ehrPracticeId: '42' } as Org
const HARVEST_RUN = {
  id: '1',
  slug: 'runslug123456789012345678',
  orgId: 10,
  actorUserId: 5,
  startedAt: new Date('2026-06-06T12:00:00.000Z'),
} as CdrIngestionRun

describe('CdrHarvestService projectFactRow writers', () => {
  it('identical patient bytes write nothing; is_active change applies without stamping deactivatedAt', async () => {
    const existing = {
      id: 7,
      ehrId: '1',
      givenName: 'Ada',
      deactivatedAt: null,
    }
    const save = vi.fn(async (row: object) => row)
    const manager = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'CdrPatient') {
          return {
            findOne: vi.fn(async () => existing),
            create: vi.fn((row: object) => row),
            save,
            update: vi.fn(async (_criteria: unknown, patch: Record<string, unknown>) => {
              Object.assign(existing, patch)
              return save(existing)
            }),
          }
        }
        return { findOne: vi.fn(), create: vi.fn(), save: vi.fn() }
      },
    }
    const service = makeServiceDefault() as unknown as { projectFactRow: ProjectFactRowFn }
    const basePayload = {
      id: 1,
      first_name: 'Ada',
      last_name: 'Lovelace',
      practice: { id: 42 },
      is_active: true,
      updated_at: '2026-06-01T12:00:00.000Z',
    }

    await expect(
      service.projectFactRow(
        manager,
        HARVEST_ORG,
        HARVEST_RUN,
        'patient',
        basePayload,
        'cap1',
        false,
      ),
    ).resolves.toBe('unchanged')
    expect(save).not.toHaveBeenCalled()

    await expect(
      service.projectFactRow(
        manager,
        HARVEST_ORG,
        HARVEST_RUN,
        'patient',
        {
          ...basePayload,
          is_active: false,
          discarded_at: '2026-09-01T00:00:00.000Z',
          updated_at: '2026-09-01T00:00:00.000Z',
        },
        'cap2',
        true,
      ),
    ).resolves.toBe('updated')
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        givenName: 'Ada',
        familyName: 'Lovelace',
        deactivatedAt: null,
      }),
    )
  })

  it('appointment-style { id, name } embed without updated_at skips the visit and does not throw', async () => {
    const visitSave = vi.fn()
    const patientSave = vi.fn()
    const manager = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'CdrPatient') {
          return { findOne: vi.fn(async () => null), create: vi.fn(), save: patientSave }
        }
        if (entity.name === 'CdrVisit') {
          return { findOne: vi.fn(async () => null), create: vi.fn(), save: visitSave }
        }
        return { findOne: vi.fn(), create: vi.fn(), save: vi.fn() }
      },
    }
    const service = makeServiceDefault() as unknown as { projectFactRow: ProjectFactRowFn }

    await expect(
      service.projectFactRow(
        manager,
        HARVEST_ORG,
        HARVEST_RUN,
        'visit',
        {
          id: 99,
          updated_at: '2026-06-01T12:00:00.000Z',
          practice: { id: 42 },
          patient: { id: 501, name: 'Ada Lovelace' },
        },
        'cap1',
        true,
      ),
    ).resolves.toBe('skipped')
    expect(visitSave).not.toHaveBeenCalled()
    expect(patientSave).not.toHaveBeenCalled()
  })

  it('policy harvest with an embedded patient and no cdr_patient does not insert a patient', async () => {
    const patientSave = vi.fn()
    const policySave = vi.fn()
    const manager = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'CdrPatient') {
          return { findOne: vi.fn(async () => null), create: vi.fn(), save: patientSave }
        }
        if (entity.name === 'CdrPatientPolicy') {
          return { findOne: vi.fn(async () => null), create: vi.fn(), save: policySave }
        }
        return { findOne: vi.fn(), create: vi.fn(), save: vi.fn() }
      },
    }
    const service = makeServiceDefault() as unknown as { projectFactRow: ProjectFactRowFn }

    await expect(
      service.projectFactRow(
        manager,
        HARVEST_ORG,
        HARVEST_RUN,
        'patient_policy',
        {
          id: 10,
          plan_name: 'Plan',
          is_active: true,
          practice: { id: 42 },
          patient: {
            id: 501,
            first_name: 'Ada',
            last_name: 'Lovelace',
            practice: { id: 42 },
            is_active: true,
            updated_at: '2026-06-01T12:00:00.000Z',
          },
        },
        'cap1',
        true,
      ),
    ).resolves.toBe(false)
    expect(patientSave).not.toHaveBeenCalled()
    expect(policySave).not.toHaveBeenCalled()
  })
})

describe('CdrHarvestService harvestSaleItemKind', () => {
  beforeEach(() => {
    mockSingleSaleItemWindow()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('does not insert a numeric sibling while remap stamp is null and facts exist', async () => {
    const counts = emptyKindCounts()
    const transaction = vi.fn(async () => {
      throw new Error('harvestSaleItemKind must not run while stamp is null and facts exist')
    })
    const dataSource = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'OrgEhrConnection') {
          return { findOne: async () => ({ billingIdsRemappedAt: null }) }
        }
        return { count: async () => 1 }
      },
      transaction,
    } as unknown as DataSource
    const client = {
      listSaleItems: vi.fn(async function* () {
        yield SALE_ITEM_PAYLOAD
      }),
    } as unknown as SunoClient
    const result = await callHarvestSaleItemKind(makeService(dataSource), { client, counts })
    expect(result.error).toBeUndefined()
    expect(result.skipped).toBe(true)
    expect(client.listSaleItems).not.toHaveBeenCalled()
    expect(transaction).not.toHaveBeenCalled()
    expect(counts.line_item.seen).toBe(0)
    expect(counts.line_item.created).toBe(0)
  })

  it('upserts line item when parent invoice exists', async () => {
    const counts = emptyKindCounts()
    const upsertCapture = vi
      .spyOn(await import('../CdrCaptureUpsert.js'), 'upsertCdrSourceCapture')
      .mockResolvedValue({ captureId: 'cap1', wasNew: true })

    const lineItemSave = vi.fn(async (row: object) => ({ ...row, id: 'line1' }))
    const lineItemCreate = vi.fn((row: object) => row)
    const lineItemFindOne = vi.fn(async () => null)

    const dataSource = {
      transaction: vi.fn(async (fn: (m: unknown) => Promise<void>) => {
        const manager = {
          getRepository: (entity: { name?: string }) => {
            if (entity.name === 'CdrInvoice') {
              return { findOne: vi.fn(async () => ({ id: 'inv1', ehrId: '6789' })) }
            }
            if (entity.name === 'CdrLineItem') {
              return { findOne: lineItemFindOne, create: lineItemCreate, save: lineItemSave }
            }
            return { findOne: vi.fn(), create: vi.fn(), save: vi.fn() }
          },
        }
        await fn(manager)
      }),
    } as unknown as DataSource

    const client = {
      listSaleItems: vi.fn(async function* () {
        yield SALE_ITEM_PAYLOAD
      }),
    } as unknown as SunoClient

    const service = makeService(withSaleItemRemapGate(dataSource))
    const result = await callHarvestSaleItemKind(service, { client, counts })

    expect(result.error).toBeUndefined()
    expect(counts.line_item.seen).toBe(1)
    expect(counts.line_item.created).toBe(1)
    expect(counts.line_item.skipped).toBe(0)
    expect(upsertCapture).toHaveBeenCalledOnce()
    expect(lineItemCreate).toHaveBeenCalledOnce()
  })

  it('skips orphan line items without writing capture or fact', async () => {
    const counts = emptyKindCounts()
    const upsertCapture = vi
      .spyOn(await import('../CdrCaptureUpsert.js'), 'upsertCdrSourceCapture')
      .mockResolvedValue({ captureId: 'cap1', wasNew: true })

    const dataSource = {
      transaction: vi.fn(async (fn: (m: unknown) => Promise<void>) => {
        const manager = {
          getRepository: (entity: { name?: string }) => {
            if (entity.name === 'CdrInvoice') {
              return { findOne: vi.fn(async () => null) }
            }
            return { findOne: vi.fn(), create: vi.fn(), save: vi.fn() }
          },
        }
        await fn(manager)
      }),
    } as unknown as DataSource

    const client = {
      listSaleItems: vi.fn(async function* () {
        yield SALE_ITEM_PAYLOAD
      }),
    } as unknown as SunoClient

    const service = makeService(withSaleItemRemapGate(dataSource))
    await callHarvestSaleItemKind(service, { client, counts })

    expect(counts.line_item.seen).toBe(1)
    expect(counts.line_item.skipped).toBe(1)
    expect(counts.line_item.created).toBe(0)
    expect(upsertCapture).not.toHaveBeenCalled()
  })

  it('identical-hash replay writes nothing on the sale-item writer', async () => {
    const counts = emptyKindCounts()
    vi.spyOn(await import('../CdrCaptureUpsert.js'), 'upsertCdrSourceCapture').mockResolvedValue({
      captureId: 'cap1',
      wasNew: false,
    })

    const lineItemSave = vi.fn()
    const dataSource = {
      transaction: vi.fn(async (fn: (m: unknown) => Promise<void>) => {
        const manager = {
          getRepository: (entity: { name?: string }) => {
            if (entity.name === 'CdrInvoice') {
              return { findOne: vi.fn(async () => ({ id: 'inv1', ehrId: '6789' })) }
            }
            if (entity.name === 'CdrLineItem') {
              return {
                findOne: vi.fn(async () => ({ id: 'line1', ehrId: '12345', invoiceId: 'old-inv' })),
                create: vi.fn(),
                save: lineItemSave,
              }
            }
            return { findOne: vi.fn(), create: vi.fn(), save: vi.fn() }
          },
        }
        await fn(manager)
      }),
    } as unknown as DataSource

    const client = {
      listSaleItems: vi.fn(async function* () {
        yield SALE_ITEM_PAYLOAD
      }),
    } as unknown as SunoClient

    await callHarvestSaleItemKind(makeService(withSaleItemRemapGate(dataSource)), {
      client,
      counts,
    })

    expect(counts.line_item.unchanged).toBe(1)
    expect(lineItemSave).not.toHaveBeenCalled()
  })

  it('later discarded_at payload still applies and attaches invoiceId', async () => {
    const counts = emptyKindCounts()
    vi.spyOn(await import('../CdrCaptureUpsert.js'), 'upsertCdrSourceCapture').mockResolvedValue({
      captureId: 'cap2',
      wasNew: true,
    })

    const lineItemSave = vi.fn(async (row: object) => ({ ...row, id: 'line1' }))
    const dataSource = {
      transaction: vi.fn(async (fn: (m: unknown) => Promise<void>) => {
        const manager = {
          getRepository: (entity: { name?: string }) => {
            if (entity.name === 'CdrInvoice') {
              return { findOne: vi.fn(async () => ({ id: 'inv1', ehrId: '6789' })) }
            }
            if (entity.name === 'CdrLineItem') {
              return {
                findOne: vi.fn(async () => ({
                  id: 'line1',
                  ehrId: '12345',
                  invoiceId: 'old-inv',
                  description: 'Service A',
                })),
                create: vi.fn((row: object) => row),
                save: lineItemSave,
              }
            }
            return { findOne: vi.fn(), create: vi.fn(), save: vi.fn() }
          },
        }
        await fn(manager)
      }),
    } as unknown as DataSource

    const client = {
      listSaleItems: vi.fn(async function* () {
        yield { ...SALE_ITEM_PAYLOAD, discarded_at: '2026-09-01T00:00:00.000Z' }
      }),
    } as unknown as SunoClient

    await callHarvestSaleItemKind(makeService(withSaleItemRemapGate(dataSource)), {
      client,
      counts,
    })

    expect(counts.line_item.updated).toBe(1)
    expect(lineItemSave).toHaveBeenCalledWith(expect.objectContaining({ invoiceId: 'inv1' }))
  })

  it('bisects a 365-day 503 into two narrower sale-item windows', async () => {
    const counts = emptyKindCounts()
    const listSaleItems = vi.fn(async function* (params: {
      afterServiceDate: Date
      beforeServiceDate: Date
    }) {
      const from = params.afterServiceDate.toISOString()
      const to = params.beforeServiceDate.toISOString()
      if (from === '2024-01-01T00:00:00.000Z' && to === '2024-12-31T00:00:00.000Z') {
        throw new SunoServerError('Suno returned 503', 503)
      }
      yield* []
    })
    const client = { listSaleItems } as unknown as SunoClient
    const result = await callHarvestSaleItemKind(makeService(withSaleItemRemapGate()), {
      client,
      counts,
    })
    expect(result.error).toBeUndefined()
    expect(listSaleItems).toHaveBeenCalledTimes(3)
    const windows = listSaleItems.mock.calls.map((call) => {
      const params = call[0] as { afterServiceDate: Date; beforeServiceDate: Date }
      return {
        from: params.afterServiceDate.toISOString(),
        to: params.beforeServiceDate.toISOString(),
        span: params.beforeServiceDate.getTime() - params.afterServiceDate.getTime(),
      }
    })
    expect(windows[0]?.from).toBe('2024-01-01T00:00:00.000Z')
    expect(windows[0]?.to).toBe('2024-12-31T00:00:00.000Z')
    expect(
      windows.filter((w) => w.from === windows[0]?.from && w.to === windows[0]?.to),
    ).toHaveLength(1)
    expect(windows[1]!.span).toBeLessThan(windows[0]!.span)
    expect(windows[2]!.span).toBeLessThan(windows[0]!.span)
  })

  it('returns error without advancing watermark when listSaleItems throws', async () => {
    const counts = emptyKindCounts()
    const client = {
      listSaleItems: vi.fn(() => ({
        [Symbol.asyncIterator]: () => ({
          next: async () => {
            throw new Error('Suno unavailable')
          },
        }),
      })),
    } as unknown as SunoClient

    const service = makeService(withSaleItemRemapGate())
    const result = await callHarvestSaleItemKind(service, { client, counts })

    expect(result.error).toBeInstanceOf(Error)
    expect((result.error as Error).message).toBe('Suno unavailable')
  })
})

describe('CdrHarvestService incremental watermark merge', () => {
  it('advances line_item and visit watermarks after successful full resync', () => {
    const runStartedAt = '2026-06-06T12:00:00.000Z'
    const kindsSucceeded = new Set<IncrementalHarvestKind>(['line_item', 'visit'])
    let state: HarvestState | null = null
    for (const kind of kindsSucceeded) {
      state = mergeIncrementalState(state, kind, runStartedAt)
    }
    expect(getIncrementalUpdatedThrough(state, 'line_item')).toBe(runStartedAt)
    expect(getIncrementalUpdatedThrough(state, 'visit')).toBe(runStartedAt)
  })

  it('holds line_item watermark when kind fails (not in kindsSucceeded)', () => {
    const previous = '2026-01-01T00:00:00.000Z'
    const runStartedAt = '2026-06-06T12:00:00.000Z'
    let state = mergeIncrementalState(null, 'line_item', previous)
    const kindsSucceeded = new Set<IncrementalHarvestKind>()
    for (const kind of kindsSucceeded) {
      state = mergeIncrementalState(state, kind, runStartedAt)
    }
    expect(getIncrementalUpdatedThrough(state, 'line_item')).toBe(previous)
  })

  it('advances line_item watermark across two successful incremental runs', () => {
    const firstRun = '2026-06-01T12:00:00.000Z'
    const secondRun = '2026-06-06T12:00:00.000Z'
    let state: HarvestState | null = null
    state = mergeIncrementalState(state, 'line_item', firstRun)
    expect(getIncrementalUpdatedThrough(state, 'line_item')).toBe(firstRun)
    state = mergeIncrementalState(state, 'line_item', secondRun)
    expect(getIncrementalUpdatedThrough(state, 'line_item')).toBe(secondRun)
  })
})
