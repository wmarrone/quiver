import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import type { DataSource } from 'typeorm'
import type { HarvestState, IncrementalHarvestKind } from '@quiver/types'
import { CdrHarvestService, HARVEST_ORDER, type KindCounts } from '../CdrHarvestService'
import type { Location } from '../../../entities/Location'
import type { Org } from '../../../entities/Org'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { SunoClient } from '../../../cdr/adapters/suno/SunoClient'
import { getIncrementalUpdatedThrough, mergeIncrementalState } from '../harvestState'
import * as appointmentHarvestWindows from '../appointmentHarvestWindows'

type UpsertResult = { location: Location; isNew: boolean; deactivationTransition: boolean }
type UpsertFn = (
  m: { getRepository: () => unknown },
  orgId: number,
  ehrSystem: number,
  partial: Partial<Location>,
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
    secrets: {} as never,
    secretsManagerClient: {} as never,
  })
}

function makeServiceDefault(): CdrHarvestService {
  return makeService({} as DataSource)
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
  it('includes appointment_type and visit in the correct order', () => {
    expect([...HARVEST_ORDER]).toEqual([
      'clinic',
      'ehr_user',
      'appointment_type',
      'patient',
      'patient_policy',
      'visit',
      'device',
      'line_item',
    ])
  })
})

describe('CdrHarvestService upsertHarvestLocation', () => {
  it('sets type=physical and passes the projected partial through verbatim on insert', async () => {
    const findOne = vi.fn().mockResolvedValue(null)
    const create = vi.fn((row: object) => row)
    const save = vi.fn(async (row: Location) => ({
      ...row,
      id: 99,
      slug: 'locslug123456789012345678',
    }))
    const manager = { getRepository: () => ({ findOne, create, save }) }

    const result = await (
      makeServiceDefault() as unknown as { upsertHarvestLocation: UpsertFn }
    ).upsertHarvestLocation(manager, 1, 1, { ehrId: '42', name: 'Main', country: 'US' }, '100')

    expect(result.isNew).toBe(true)
    expect(result.deactivationTransition).toBe(false)
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'physical',
        ehrId: '42',
        sourceCaptureId: '100',
        country: 'US',
      }),
    )
  })

  it('does not overwrite type on update', async () => {
    const existing = {
      id: 5,
      orgId: 1,
      ehrSystem: 1,
      ehrId: '42',
      type: 'virtual',
      name: 'Old',
      slug: 'locslug123456789012345678',
      deactivatedAt: null,
    } as Location
    const findOne = vi.fn().mockResolvedValue(existing)
    const create = vi.fn()
    const save = vi.fn(async (row: Location) => row)
    const manager = { getRepository: () => ({ findOne, create, save }) }

    const result = await (
      makeServiceDefault() as unknown as { upsertHarvestLocation: UpsertFn }
    ).upsertHarvestLocation(manager, 1, 1, { ehrId: '42', name: 'Updated' }, '100')

    expect(result.isNew).toBe(false)
    expect(result.deactivationTransition).toBe(false)
    expect(create).not.toHaveBeenCalled()
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ type: 'virtual' }))
  })

  it('flags deactivationTransition when an active row becomes inactive', async () => {
    const existing = {
      id: 5,
      orgId: 1,
      ehrSystem: 1,
      ehrId: '42',
      type: 'physical',
      name: 'Old',
      slug: 'locslug123456789012345678',
      deactivatedAt: null,
    } as Location
    const findOne = vi.fn().mockResolvedValue(existing)
    const create = vi.fn()
    const save = vi.fn(async (row: Location) => row)
    const manager = { getRepository: () => ({ findOne, create, save }) }

    const result = await (
      makeServiceDefault() as unknown as { upsertHarvestLocation: UpsertFn }
    ).upsertHarvestLocation(
      manager,
      1,
      1,
      { ehrId: '42', name: 'Old', deactivatedAt: new Date('2024-06-01T00:00:00.000Z') },
      '100',
    )

    expect(result.isNew).toBe(false)
    expect(result.deactivationTransition).toBe(true)
  })

  it('does not flag deactivationTransition when the row was already inactive', async () => {
    const existing = {
      id: 5,
      orgId: 1,
      ehrSystem: 1,
      ehrId: '42',
      type: 'physical',
      name: 'Old',
      slug: 'locslug123456789012345678',
      deactivatedAt: new Date('2024-01-01T00:00:00.000Z'),
    } as Location
    const findOne = vi.fn().mockResolvedValue(existing)
    const create = vi.fn()
    const save = vi.fn(async (row: Location) => row)
    const manager = { getRepository: () => ({ findOne, create, save }) }

    const result = await (
      makeServiceDefault() as unknown as { upsertHarvestLocation: UpsertFn }
    ).upsertHarvestLocation(
      manager,
      1,
      1,
      { ehrId: '42', name: 'Old', deactivatedAt: new Date('2024-06-01T00:00:00.000Z') },
      '100',
    )

    expect(result.deactivationTransition).toBe(false)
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
