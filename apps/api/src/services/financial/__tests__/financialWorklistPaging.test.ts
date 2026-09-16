import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { currentMonthWindow } from '../locationMonthWindow'
import { listUndeliveredDevicesWorklist, type FinancialWorklistPage } from '../financialWorklists'
import type { FinancialCatalog } from '../financialCatalog'

const asOf = new Date('2026-09-15T17:00:00.000Z')
const chicago = currentMonthWindow(asOf, 'America/Chicago')

const catalog: FinancialCatalog = {
  orgIds: [10],
  locationIds: [11],
  locations: [
    {
      id: 11,
      slug: 'main',
      name: 'Main',
      unattributed: false,
      orgId: 10,
      operatingUnitId: null,
      timeZone: 'America/Chicago',
      window: { ...chicago, locationId: 11 },
    },
  ],
  windowById: new Map([[11, { ...chicago, locationId: 11 }]]),
  union: { startInclusive: chicago.startInclusive, endExclusive: chicago.endExclusive },
}

const page: FinancialWorklistPage = {
  kind: 'undelivered-devices',
  page: 2,
  pageSize: 25,
  order: 'DESC',
}

describe('financial worklist SQL paging', () => {
  it('clones for COUNT and applies skip/take instead of loading every PHI row', async () => {
    const state = { skip: 0, take: 0, counted: false, cloned: false }
    const qb: Record<string, unknown> = {}
    const chain = () => qb
    qb.innerJoin = vi.fn(chain)
    qb.select = vi.fn(chain)
    qb.addSelect = vi.fn(chain)
    qb.where = vi.fn(chain)
    qb.andWhere = vi.fn(chain)
    qb.orderBy = vi.fn(chain)
    qb.addOrderBy = vi.fn(chain)
    qb.clone = vi.fn(() => {
      state.cloned = true
      return {
        getCount: async () => {
          state.counted = true
          return 80
        },
      }
    })
    qb.skip = vi.fn((n: number) => {
      state.skip = n
      return qb
    })
    qb.take = vi.fn((n: number) => {
      state.take = n
      return qb
    })
    qb.getRawMany = vi.fn(async () => [])

    const ds = {
      getRepository: () => ({ createQueryBuilder: () => qb }),
    } as unknown as DataSource

    const result = await listUndeliveredDevicesWorklist(
      ds,
      catalog,
      'https://app.suno.tech',
      page,
      'portfolio',
    )
    expect(state.cloned).toBe(true)
    expect(state.counted).toBe(true)
    expect(state.skip).toBe(25)
    expect(state.take).toBe(25)
    expect(result.total).toBe(80)
    expect(result.items).toEqual([])
    expect(result.page).toBe(2)
    expect(result.pageSize).toBe(25)
    expect(result.view).toBe('portfolio')
  })
})
