import { describe, expect, it, vi } from 'vitest'
import { emptyAdjustmentBuckets } from '@quiver/types'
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

function revenueSource(deliveryRows: Array<Record<string, unknown>>) {
  const invoiceQb = {
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    groupBy: vi.fn().mockReturnThis(),
    addGroupBy: vi.fn().mockReturnThis(),
    getRawMany: vi.fn().mockResolvedValueOnce(deliveryRows).mockResolvedValueOnce([]),
  }
  return {
    invoiceQb,
    dataSource: {
      getRepository: () => ({ createQueryBuilder: () => invoiceQb }),
      query: vi.fn().mockResolvedValue([]),
    },
  }
}

describe('queryRevenueMonthlySeries', () => {
  it('returns ordered monthly snapshots for T3 from a single grouped query', async () => {
    // MySQL MONTH() is 1–12
    const { invoiceQb, dataSource } = revenueSource([
      {
        year: 2026,
        month: 3,
        locationId: 1,
        netCents: '40000',
        tpaNetCents: '0',
        units: '0',
        tpaUnits: '0',
      },
      {
        year: 2026,
        month: 4,
        locationId: 1,
        netCents: '40000',
        tpaNetCents: '0',
        units: '0',
        tpaUnits: '0',
      },
      {
        year: 2026,
        month: 5,
        locationId: 1,
        netCents: '43450',
        tpaNetCents: '0',
        units: '0',
        tpaUnits: '0',
      },
    ])

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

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
      adjustmentBuckets: emptyAdjustmentBuckets(),
    })
    expect(series[2]).toEqual({
      periodStart: '2026-05-01',
      periodEnd: '2026-05-31',
      revenueCents: 43450,
      revenue: 435,
      adjustmentBuckets: emptyAdjustmentBuckets(),
    })
    expect(invoiceQb.getRawMany).toHaveBeenCalledTimes(2)
  })

  it('zero-fills months missing from the grouped result', async () => {
    const { dataSource } = revenueSource([
      {
        year: 2026,
        month: 5,
        locationId: 1,
        netCents: '10000',
        tpaNetCents: '0',
        units: '0',
        tpaUnits: '0',
      },
    ])

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const series = await queryRevenueMonthlySeries(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(series.map((p) => p.revenueCents)).toEqual([0, 0, 10000])
  })
})

describe('queryVcpPlannerRevenueActuals', () => {
  it('sums monthly revenue for the card total', async () => {
    const { dataSource } = revenueSource([
      {
        year: 2026,
        month: 3,
        locationId: 1,
        netCents: '40000',
        tpaNetCents: '0',
        units: '0',
        tpaUnits: '0',
      },
      {
        year: 2026,
        month: 4,
        locationId: 1,
        netCents: '40000',
        tpaNetCents: '0',
        units: '0',
        tpaUnits: '0',
      },
      {
        year: 2026,
        month: 5,
        locationId: 1,
        netCents: '43450',
        tpaNetCents: '0',
        units: '0',
        tpaUnits: '0',
      },
    ])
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
