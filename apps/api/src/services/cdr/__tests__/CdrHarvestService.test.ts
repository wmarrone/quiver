import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrHarvestService, HARVEST_ORDER } from '../CdrHarvestService'
import type { Location } from '../../../entities/Location'

type UpsertResult = { location: Location; isNew: boolean; deactivationTransition: boolean }
type UpsertFn = (
  m: { getRepository: () => unknown },
  orgId: number,
  ehrSystem: number,
  partial: Partial<Location>,
  captureId: string,
) => Promise<UpsertResult>

function makeService(): CdrHarvestService {
  return new CdrHarvestService({
    dataSource: {} as DataSource,
    secrets: {} as never,
    secretsManagerClient: {} as never,
  })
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
      makeService() as unknown as { upsertHarvestLocation: UpsertFn }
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
      makeService() as unknown as { upsertHarvestLocation: UpsertFn }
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
      makeService() as unknown as { upsertHarvestLocation: UpsertFn }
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
      makeService() as unknown as { upsertHarvestLocation: UpsertFn }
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
