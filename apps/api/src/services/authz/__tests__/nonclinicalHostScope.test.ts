import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { hostVisibleInNonclinicalScope } from '../nonclinicalHostScope'

function mockDataSourceWithCount(count: number) {
  const getCount = vi.fn(async () => count)
  const qb = {
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getCount,
  }
  const getRepository = vi.fn(() => ({
    createQueryBuilder: vi.fn(() => qb),
  }))
  return {
    dataSource: { getRepository } as unknown as DataSource,
    getRepository,
    qb,
    getCount,
  }
}

describe('hostVisibleInNonclinicalScope (staff branch)', () => {
  it('fails closed (returns false without querying) when hostOrgId is omitted under unit scope', async () => {
    const { dataSource, getRepository } = mockDataSourceWithCount(1)
    const visible = await hostVisibleInNonclinicalScope(
      dataSource,
      { kind: 'units', operatingUnitIds: [1], locationIds: [101], operatingUnitSlugs: ['ou-1'] },
      'staff',
      42,
    )
    expect(visible).toBe(false)
    expect(getRepository).not.toHaveBeenCalled()
  })

  it('returns false without querying when unit scope has no locationIds', async () => {
    const { dataSource, getRepository } = mockDataSourceWithCount(1)
    const visible = await hostVisibleInNonclinicalScope(
      dataSource,
      { kind: 'units', operatingUnitIds: [], locationIds: [], operatingUnitSlugs: [] },
      'staff',
      42,
      10,
    )
    expect(visible).toBe(false)
    expect(getRepository).not.toHaveBeenCalled()
  })

  it('returns true when provider has an active in-scope user_location in hostOrgId', async () => {
    const { dataSource, getCount, qb } = mockDataSourceWithCount(1)
    const visible = await hostVisibleInNonclinicalScope(
      dataSource,
      {
        kind: 'units',
        operatingUnitIds: [1],
        locationIds: [101, 102],
        operatingUnitSlugs: ['ou-1'],
      },
      'staff',
      42,
      10,
    )
    expect(visible).toBe(true)
    expect(getCount).toHaveBeenCalledTimes(1)
    expect(qb.andWhere).toHaveBeenCalledWith('l.orgId = :orgId', { orgId: 10 })
    expect(qb.andWhere).toHaveBeenCalledWith('l.deactivatedAt IS NULL')
  })

  it('returns false when provider has no active in-scope user_location in hostOrgId', async () => {
    const { dataSource } = mockDataSourceWithCount(0)
    const visible = await hostVisibleInNonclinicalScope(
      dataSource,
      { kind: 'units', operatingUnitIds: [1], locationIds: [101], operatingUnitSlugs: ['ou-1'] },
      'staff',
      42,
      10,
    )
    expect(visible).toBe(false)
  })

  it('allows unrestricted scope and denies none scope', async () => {
    const { dataSource } = mockDataSourceWithCount(0)
    expect(
      await hostVisibleInNonclinicalScope(dataSource, { kind: 'unrestricted' }, 'staff', 42),
    ).toBe(true)
    expect(await hostVisibleInNonclinicalScope(dataSource, { kind: 'none' }, 'staff', 42, 10)).toBe(
      false,
    )
  })
})
