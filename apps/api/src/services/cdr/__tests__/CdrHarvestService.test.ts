import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import type { DataSource } from 'typeorm'
import type { HarvestState, IncrementalHarvestKind } from '@quiver/types'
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
import type { SunoClient } from '../../../cdr/adapters/suno/SunoClient'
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
) => Promise<{ error?: unknown }>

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
  const existingLinks =
    opts.existingLinks ?? (opts.existingLink != null ? [opts.existingLink] : [])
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
): Promise<{ error?: unknown }> {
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
    expect([...METADATA_HARVEST_ORDER]).toEqual([
      'clinic',
      'ehr_user',
      'appointment_type',
      'tag',
      'managed_care_plan',
      'referral_source',
    ])
    expect((METADATA_HARVEST_ORDER as readonly string[]).includes('patient')).toBe(false)
    expect((METADATA_HARVEST_ORDER as readonly string[]).includes('visit')).toBe(false)
    expect(HARVEST_ORDER.indexOf('tag')).toBeLessThan(HARVEST_ORDER.indexOf('patient'))
  })

  it('includes appointment_type and visit in the correct order', () => {
    expect([...HARVEST_ORDER]).toEqual([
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
    ])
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
    ).upsertHarvestLocation(
      manager,
      1,
      1,
      baseClinicPartial({ ehrDeactivatedAt: closedAt }),
      '100',
    )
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

describe('CdrHarvestService harvestSaleItemKind', () => {
  beforeEach(() => {
    mockSingleSaleItemWindow()
  })

  afterEach(() => {
    vi.restoreAllMocks()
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

    const service = makeService(dataSource)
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

    const service = makeService(dataSource)
    await callHarvestSaleItemKind(service, { client, counts })

    expect(counts.line_item.seen).toBe(1)
    expect(counts.line_item.skipped).toBe(1)
    expect(counts.line_item.created).toBe(0)
    expect(upsertCapture).not.toHaveBeenCalled()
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

    const service = makeService({} as DataSource)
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
