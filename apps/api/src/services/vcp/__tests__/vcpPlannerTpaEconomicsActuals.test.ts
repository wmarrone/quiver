import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  computeTpaEconomicsActual,
  queryTpaEconomicsByLocation,
  queryVcpPlannerTpaEconomicsActuals,
} from '../vcpPlannerTpaEconomicsActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

const emptyBuckets = {
  price_concession: 0,
  write_off: 0,
  negotiated_rate: 0,
  other: 0,
}

describe('computeTpaEconomicsActual', () => {
  it('averages fitting-fee and add-on cents to whole USD per fitting line', () => {
    expect(computeTpaEconomicsActual(130000, 2, 30000)).toEqual({
      tpaFitFeeActual: 650,
      tpaAddlRevenueActual: 150,
    })
  })

  it('returns nulls when fitting-fee line count is zero', () => {
    expect(computeTpaEconomicsActual(100000, 0, 50000)).toEqual({
      tpaFitFeeActual: null,
      tpaAddlRevenueActual: null,
    })
  })
})

function dataSourceFor() {
  return {
    getRepository: () => ({ createQueryBuilder: () => lineQb }),
    query: vi.fn().mockResolvedValue([]),
  }
}

let lineQb: {
  innerJoin: ReturnType<typeof vi.fn>
  leftJoin: ReturnType<typeof vi.fn>
  select: ReturnType<typeof vi.fn>
  addSelect: ReturnType<typeof vi.fn>
  where: ReturnType<typeof vi.fn>
  andWhere: ReturnType<typeof vi.fn>
  getRawMany: ReturnType<typeof vi.fn>
}

describe('queryVcpPlannerTpaEconomicsActuals', () => {
  beforeEach(() => {
    lineQb = {
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawMany: vi.fn(),
    }
  })

  it('returns fit fee and add-on from mapped FEE lines', async () => {
    lineQb.getRawMany.mockResolvedValue([
      {
        locationId: 1,
        lineId: 'fit-a',
        invoiceId: 'inv-1',
        preTaxCents: '65000',
        deliveredOn: '2026-04-15',
        feeRole: 'tpa_fitting_fee',
      },
      {
        locationId: 1,
        lineId: 'fit-b',
        invoiceId: 'inv-1',
        preTaxCents: '65000',
        deliveredOn: '2026-04-16',
        feeRole: 'tpa_fitting_fee',
      },
      {
        locationId: 1,
        lineId: 'add-a',
        invoiceId: 'inv-2',
        preTaxCents: '30000',
        deliveredOn: '2026-05-01',
        feeRole: 'tpa_addl',
      },
    ])

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = dataSourceFor()
    const result = await queryVcpPlannerTpaEconomicsActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual({
      tpaFitFeeActual: 650,
      tpaAddlRevenueActual: 150,
      fitBuckets: emptyBuckets,
      addlBuckets: emptyBuckets,
    })
    expect(lineQb.leftJoin).toHaveBeenCalled()
    expect(lineQb.innerJoin).toHaveBeenCalledWith(
      'cdr_fee_mapping',
      'fm',
      'fm.org_id = line.org_id AND fm.description = line.description',
    )
    expect(lineQb.andWhere).toHaveBeenCalledWith('line.type_code = :feeType', { feeType: 'FEE' })
    expect(lineQb.addSelect).toHaveBeenCalledWith('line.id', 'lineId')
    expect(lineQb.addSelect).toHaveBeenCalledWith('fm.fee_role', 'feeRole')
    expect(lineQb.andWhere).not.toHaveBeenCalledWith(
      expect.stringContaining('managed_care_plan IS NOT NULL'),
    )
    expect(lineQb.andWhere).not.toHaveBeenCalledWith(
      expect.stringContaining('EXISTS'),
      expect.objectContaining({ haidTypeCode: 'HAID' }),
    )
    expect(dataSource.query).toHaveBeenCalled()
    const [concessionSql] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(concessionSql).toContain('cdr_adjustment')
  })

  it('returns nulls when no fitting-fee lines are mapped', async () => {
    lineQb.getRawMany.mockResolvedValue([])

    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))
    const result = await queryVcpPlannerTpaEconomicsActuals(dataSourceFor() as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual({
      tpaFitFeeActual: null,
      tpaAddlRevenueActual: null,
      fitBuckets: emptyBuckets,
      addlBuckets: emptyBuckets,
    })
  })

  it('pools TPA economics across locations', async () => {
    lineQb.getRawMany.mockResolvedValue([
      {
        locationId: 1,
        lineId: 'fit-a',
        invoiceId: 'inv-1',
        preTaxCents: '65000',
        deliveredOn: '2026-04-15',
        feeRole: 'tpa_fitting_fee',
      },
      {
        locationId: 1,
        lineId: 'add-a',
        invoiceId: 'inv-1',
        preTaxCents: '10000',
        deliveredOn: '2026-04-15',
        feeRole: 'tpa_addl',
      },
      {
        locationId: 0,
        lineId: 'fit-b',
        invoiceId: 'inv-2',
        preTaxCents: '65000',
        deliveredOn: '2026-05-01',
        feeRole: 'tpa_fitting_fee',
      },
      {
        locationId: 0,
        lineId: 'add-b',
        invoiceId: 'inv-2',
        preTaxCents: '20000',
        deliveredOn: '2026-05-01',
        feeRole: 'tpa_addl',
      },
    ])

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const result = await queryVcpPlannerTpaEconomicsActuals(dataSourceFor() as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual({
      tpaFitFeeActual: 650,
      tpaAddlRevenueActual: 150,
      fitBuckets: emptyBuckets,
      addlBuckets: emptyBuckets,
    })
  })

  it('loads a fee delivered before the window when a no-line concession posts in the window', async () => {
    lineQb.getRawMany.mockResolvedValue([])
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = dataSourceFor()
    dataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('cdr_adjustment')) {
        return [{ invoiceId: 'inv-old', lineId: null, postedOn: '2026-05-12', cents: -1500 }]
      }
      if (sql.includes('fee_role') && sql.includes('line.invoice_id IN')) {
        return [
          {
            locationId: 1,
            lineId: 'fee-old',
            invoiceId: 'inv-old',
            preTaxCents: 10_000,
            deliveredOn: '2026-02-01',
            feeRole: 'tpa_fitting_fee',
          },
        ]
      }
      if (sql.includes('line.invoice_id IN')) {
        return [{ id: 'fee-old', invoiceId: 'inv-old', preTaxCents: 10_000 }]
      }
      return []
    })
    const rows = await queryTpaEconomicsByLocation(dataSource as never, { orgIds: [10], window })
    expect(rows).toEqual([
      {
        locationId: 1,
        fitCents: -1500,
        fitCount: 0,
        addlCents: 0,
        fitBuckets: {
          price_concession: 0,
          write_off: 0,
          negotiated_rate: 0,
          other: -1500,
        },
        addlBuckets: { price_concession: 0, write_off: 0, negotiated_rate: 0, other: 0 },
      },
    ])
  })

  it('counts cents but not a fitting when a no-line concession posts before a later delivery', async () => {
    lineQb.getRawMany.mockResolvedValue([])
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = dataSourceFor()
    dataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('cdr_adjustment')) {
        return [{ invoiceId: 'inv-later', lineId: null, postedOn: '2026-05-12', cents: -1500 }]
      }
      if (sql.includes('fee_role') && sql.includes('line.invoice_id IN')) {
        return [
          {
            locationId: 1,
            lineId: 'fee-later',
            invoiceId: 'inv-later',
            preTaxCents: 10_000,
            deliveredOn: '2026-06-15',
            feeRole: 'tpa_fitting_fee',
          },
        ]
      }
      if (sql.includes('line.invoice_id IN')) {
        return [{ id: 'fee-later', invoiceId: 'inv-later', preTaxCents: 10_000 }]
      }
      return []
    })
    const rows = await queryTpaEconomicsByLocation(dataSource as never, { orgIds: [10], window })
    expect(rows).toEqual([
      {
        locationId: 1,
        fitCents: -1500,
        fitCount: 0,
        addlCents: 0,
        fitBuckets: {
          price_concession: 0,
          write_off: 0,
          negotiated_rate: 0,
          other: -1500,
        },
        addlBuckets: { price_concession: 0, write_off: 0, negotiated_rate: 0, other: 0 },
      },
    ])
  })
})
