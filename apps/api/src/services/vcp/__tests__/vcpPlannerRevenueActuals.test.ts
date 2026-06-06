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
    andWhere: ReturnType<typeof vi.fn>
    getRawOne: ReturnType<typeof vi.fn>
  }

  beforeEach(() => {
    invoiceQb = {
      select: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawOne: vi.fn(),
    }
  })

  it('returns ordered monthly snapshots for T3', async () => {
    invoiceQb.getRawOne
      .mockResolvedValueOnce({ totalCents: '40000' })
      .mockResolvedValueOnce({ totalCents: '40000' })
      .mockResolvedValueOnce({ totalCents: '43450' })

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
    expect(invoiceQb.getRawOne).toHaveBeenCalledTimes(3)
  })
})

describe('queryVcpPlannerRevenueActuals', () => {
  it('sums monthly revenue for the card total', async () => {
    const invoiceQb = {
      select: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawOne: vi
        .fn()
        .mockResolvedValueOnce({ totalCents: '40000' })
        .mockResolvedValueOnce({ totalCents: '40000' })
        .mockResolvedValueOnce({ totalCents: '43450' }),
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
