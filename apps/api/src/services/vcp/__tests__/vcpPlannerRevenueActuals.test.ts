import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  queryRevenueMonthlySeries,
  queryVcpPlannerRevenueActuals,
  revenueActualFromCents,
} from '../vcpPlannerRevenueActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

describe('revenueActualFromCents', () => {
  it('rounds cents to whole USD', () => {
    expect(revenueActualFromCents(123450)).toBe(1235)
  })
})

describe('queryRevenueMonthlySeries', () => {
  let invoiceQb: {
    select: ReturnType<typeof vi.fn>
    addSelect: ReturnType<typeof vi.fn>
    andWhere: ReturnType<typeof vi.fn>
    groupBy: ReturnType<typeof vi.fn>
    addGroupBy: ReturnType<typeof vi.fn>
    getRawMany: ReturnType<typeof vi.fn>
  }

  beforeEach(() => {
    invoiceQb = {
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn(),
    }
  })

  it('returns ordered monthly snapshots for T3 from a single grouped query', async () => {
    // MySQL MONTH() is 1–12
    invoiceQb.getRawMany.mockResolvedValueOnce([
      { year: 2026, month: 3, totalCents: '40000' },
      { year: 2026, month: 4, totalCents: '40000' },
      { year: 2026, month: 5, totalCents: '43450' },
    ])

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => invoiceQb }),
    }

    const series = await queryRevenueMonthlySeries(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(series).toHaveLength(3)
    expect(series[0]).toEqual({
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      revenueCents: 40000,
      revenue: 400,
    })
    expect(series[2]).toEqual({
      periodStart: '2026-05-01',
      periodEnd: '2026-05-31',
      revenueCents: 43450,
      revenue: 435,
    })
    expect(invoiceQb.getRawMany).toHaveBeenCalledTimes(1)
  })

  it('zero-fills months missing from the grouped result', async () => {
    invoiceQb.getRawMany.mockResolvedValueOnce([{ year: 2026, month: 5, totalCents: '10000' }])

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => invoiceQb }),
    }

    const series = await queryRevenueMonthlySeries(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(series.map((p) => p.revenueCents)).toEqual([0, 0, 10000])
  })
})

describe('queryVcpPlannerRevenueActuals', () => {
  it('sums monthly revenue for the card total', async () => {
    const invoiceQb = {
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockResolvedValueOnce([
        { year: 2026, month: 3, totalCents: '40000' },
        { year: 2026, month: 4, totalCents: '40000' },
        { year: 2026, month: 5, totalCents: '43450' },
      ]),
    }
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => invoiceQb }),
    }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result.revenueCents).toBe(123450)
    expect(result.revenueActual).toBe(1235)
    expect(result.revenueMonthlySeries).toHaveLength(3)
  })
})
