import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { Location } from '../../../entities/Location'
import type { LocationEhrLink } from '../../../entities/LocationEhrLink'
import type { Org } from '../../../entities/Org'
import { LocationEhrLinkConflictError, LocationEhrLinkService } from '../LocationEhrLinkService'

describe('LocationEhrLinkService attach', () => {
  it('allows attach when the Location already has a different clinic id', async () => {
    const created: LocationEhrLink[] = []
    const findOne = vi.fn().mockResolvedValue(null)
    const find = vi.fn().mockResolvedValue([
      {
        id: 1,
        ehrId: '10',
        locationId: 5,
        isCdrPrimary: true,
        deactivatedAt: new Date('2026-01-01T00:00:00.000Z'),
        ehrName: 'Closed',
        ehrUpdatedAt: null,
        ehrCreatedAt: null,
        sourceCaptureId: 'c1',
      },
    ])
    const save = vi.fn(async (row: LocationEhrLink) => {
      created.push(row)
      return { ...row, slug: 'newlink12345678901234567', id: 2 }
    })
    const create = vi.fn((row: object) => row)
    const ds = {
      getRepository: () => ({ findOne, find, save, create }),
      manager: { getRepository: () => ({ find }) },
    } as unknown as DataSource
    const service = new LocationEhrLinkService(ds)
    const link = await service.attach({
      org: { id: 2, ehrSystem: 1 } as Org,
      location: { id: 5, slug: 'locslug123456789012345678' } as Location,
      ehrId: '99',
    })
    expect(link.ehrId).toBe('99')
    expect((created[0] as { isCdrPrimary?: boolean }).isCdrPrimary).toBe(false)
  })

  it('copies deactivated_at from the existing primary', async () => {
    const closed = new Date('2026-01-01T00:00:00.000Z')
    const findOne = vi.fn().mockResolvedValue(null)
    const find = vi.fn().mockResolvedValue([
      {
        id: 1,
        ehrId: '42',
        locationId: 1,
        isCdrPrimary: true,
        deactivatedAt: closed,
        ehrName: 'Old',
        ehrUpdatedAt: null,
        ehrCreatedAt: null,
        sourceCaptureId: 'c1',
      },
    ])
    const save = vi.fn(async (row: LocationEhrLink) => row)
    const create = vi.fn((row: object) => row)
    const ds = {
      getRepository: () => ({ findOne, find, save, create }),
      manager: { getRepository: () => ({ find }) },
    } as unknown as DataSource
    const service = new LocationEhrLinkService(ds)
    const link = await service.attach({
      org: { id: 2, ehrSystem: 1 } as Org,
      location: { id: 8, slug: 'otherslug123456789012345' } as Location,
      ehrId: '42',
    })
    expect(link.deactivatedAt).toEqual(closed)
    expect(link.ehrName).toBe('Old')
    expect(link.isCdrPrimary).toBe(false)
  })

  it('409s when the Location already has this clinic id', async () => {
    const findOne = vi.fn().mockResolvedValue({ id: 3, ehrId: '42' })
    const ds = {
      getRepository: () => ({ findOne }),
      manager: { getRepository: () => ({ find: vi.fn() }) },
    } as unknown as DataSource
    const service = new LocationEhrLinkService(ds)
    await expect(
      service.attach({
        org: { id: 2, ehrSystem: 1 } as Org,
        location: { id: 5, slug: 'locslug123456789012345678' } as Location,
        ehrId: '42',
      }),
    ).rejects.toBeInstanceOf(LocationEhrLinkConflictError)
  })
})
