import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { currentMonthWindow } from '../locationMonthWindow'
import {
  listBillingQueueLedger,
  listInvoicedLedger,
  type FinancialLedgerPage,
} from '../financialLedgers'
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

const page: FinancialLedgerPage = {
  kind: 'invoiced',
  page: 2,
  pageSize: 25,
  order: 'DESC',
}

function chainable() {
  const qb: Record<string, unknown> = {}
  const chain = () => qb
  qb.innerJoin = vi.fn(chain)
  qb.leftJoin = vi.fn(chain)
  qb.select = vi.fn(chain)
  qb.addSelect = vi.fn(chain)
  qb.where = vi.fn(chain)
  qb.andWhere = vi.fn(chain)
  qb.setParameters = vi.fn(chain)
  qb.groupBy = vi.fn(chain)
  qb.addGroupBy = vi.fn(chain)
  qb.orderBy = vi.fn(chain)
  qb.addOrderBy = vi.fn(chain)
  return qb
}

describe('financial ledger SQL paging', () => {
  it('counts distinct invoices and applies skip/take instead of loading every PHI row', async () => {
    const state = { skip: 0, take: 0, counted: false }
    const countQb = chainable()
    countQb.getRawOne = vi.fn(async () => {
      state.counted = true
      return { cnt: 80 }
    })
    const pageQb = chainable()
    pageQb.skip = vi.fn((n: number) => {
      state.skip = n
      return pageQb
    })
    pageQb.take = vi.fn((n: number) => {
      state.take = n
      return pageQb
    })
    pageQb.getRawMany = vi.fn(async () => [])

    let calls = 0
    const ds = {
      getRepository: () => ({
        createQueryBuilder: () => {
          calls += 1
          return calls === 1 ? countQb : pageQb
        },
      }),
    } as unknown as DataSource

    const result = await listInvoicedLedger(
      ds,
      catalog,
      'https://app.suno.tech',
      page,
      'practice',
    )
    expect(state.counted).toBe(true)
    expect(state.skip).toBe(25)
    expect(state.take).toBe(25)
    expect(result.total).toBe(80)
    expect(result.items).toEqual([])
    expect(result.kind).toBe('invoiced')
  })

  it('billing-queue counts distinct invoices, pages in SQL, and filters queue statuses without a month window', async () => {
    const state = { skip: 0, take: 0, counted: false }
    const predicates: string[] = []
    const params: unknown[] = []
    const track = (qb: Record<string, unknown>) => {
      qb.andWhere = vi.fn((sql: string, extra?: unknown) => {
        predicates.push(sql)
        if (extra != null) params.push(extra)
        return qb
      })
    }
    const countQb = chainable()
    track(countQb)
    countQb.getRawOne = vi.fn(async () => {
      state.counted = true
      return { cnt: 12 }
    })
    const pageQb = chainable()
    track(pageQb)
    pageQb.skip = vi.fn((n: number) => {
      state.skip = n
      return pageQb
    })
    pageQb.take = vi.fn((n: number) => {
      state.take = n
      return pageQb
    })
    pageQb.getRawMany = vi.fn(async () => [])

    let calls = 0
    const ds = {
      getRepository: () => ({
        createQueryBuilder: () => {
          calls += 1
          return calls === 1 ? countQb : pageQb
        },
      }),
    } as unknown as DataSource

    const result = await listBillingQueueLedger(
      ds,
      catalog,
      'https://app.suno.tech',
      { ...page, kind: 'billing-queue' },
      'practice',
    )
    expect(state.counted).toBe(true)
    expect(state.skip).toBe(25)
    expect(state.take).toBe(25)
    expect(result.total).toBe(12)
    expect(result.items).toEqual([])
    expect(result.kind).toBe('billing-queue')
    expect(predicates.some((sql) => sql.includes('invoice.status IN (:...queueStatuses)'))).toBe(
      true,
    )
    expect(params).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ queueStatuses: ['ready_to_bill', 'in_billing'] }),
      ]),
    )
    expect(predicates.join('\n')).not.toMatch(/Start\d+|End\d+|issuedAt >=|issued_at >=/i)
  })
})
