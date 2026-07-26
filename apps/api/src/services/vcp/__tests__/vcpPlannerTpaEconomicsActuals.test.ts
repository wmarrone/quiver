import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  computeTpaEconomicsActual,
  queryVcpPlannerTpaEconomicsActuals,
} from '../vcpPlannerTpaEconomicsActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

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

describe('queryVcpPlannerTpaEconomicsActuals', () => {
  let lineQb: {
    innerJoin: ReturnType<typeof vi.fn>
    select: ReturnType<typeof vi.fn>
    addSelect: ReturnType<typeof vi.fn>
    where: ReturnType<typeof vi.fn>
    andWhere: ReturnType<typeof vi.fn>
    groupBy: ReturnType<typeof vi.fn>
    getRawMany: ReturnType<typeof vi.fn>
  }

  beforeEach(() => {
    lineQb = {
      innerJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn(),
    }
  })

  it('returns fit fee and add-on from mapped FEE lines', async () => {
    lineQb.getRawMany.mockResolvedValue([
      { locationId: 1, fitCents: '130000', fitCount: '2', addlCents: '30000' },
    ])

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => lineQb }),
    }

    const result = await queryVcpPlannerTpaEconomicsActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual({ tpaFitFeeActual: 650, tpaAddlRevenueActual: 150 })
    expect(lineQb.innerJoin).toHaveBeenCalledWith(
      'cdr_fee_mapping',
      'fm',
      'fm.org_id = line.org_id AND fm.description = line.description',
    )
    expect(lineQb.andWhere).toHaveBeenCalledWith('line.typeCode = :feeType', { feeType: 'FEE' })
    expect(lineQb.andWhere).toHaveBeenCalledWith('CAST(line.totalAmountCents AS SIGNED) > 0')
    expect(lineQb.andWhere).not.toHaveBeenCalledWith(
      expect.stringContaining('managed_care_plan IS NOT NULL'),
    )
    expect(lineQb.andWhere).not.toHaveBeenCalledWith(
      expect.stringContaining('EXISTS'),
      expect.objectContaining({ haidTypeCode: 'HAID' }),
    )
    expect(lineQb.groupBy).toHaveBeenCalled()
  })

  it('returns nulls when no fitting-fee lines are mapped', async () => {
    lineQb.getRawMany.mockResolvedValue([])

    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => lineQb }),
    }

    const result = await queryVcpPlannerTpaEconomicsActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual({ tpaFitFeeActual: null, tpaAddlRevenueActual: null })
  })

  it('pools TPA economics across locations', async () => {
    lineQb.getRawMany.mockResolvedValue([
      { locationId: 1, fitCents: '65000', fitCount: '1', addlCents: '10000' },
      { locationId: 0, fitCents: '65000', fitCount: '1', addlCents: '20000' },
    ])

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => lineQb }),
    }

    const result = await queryVcpPlannerTpaEconomicsActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual({ tpaFitFeeActual: 650, tpaAddlRevenueActual: 150 })
  })
})
