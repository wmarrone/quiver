import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  computeTpaEconomicsActual,
  queryVcpPlannerTpaEconomicsActuals,
} from '../vcpPlannerTpaEconomicsActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

describe('computeTpaEconomicsActual', () => {
  it('averages HAID and add-on cents to whole USD per invoice', () => {
    expect(computeTpaEconomicsActual(130000, 30000, 2)).toEqual({
      tpaFitFeeActual: 650,
      tpaAddlRevenueActual: 150,
    })
  })

  it('returns nulls when invoice count is zero', () => {
    expect(computeTpaEconomicsActual(100000, 50000, 0)).toEqual({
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
    getRawOne: ReturnType<typeof vi.fn>
  }

  beforeEach(() => {
    lineQb = {
      innerJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawOne: vi.fn(),
    }
  })

  it('returns fit fee and add-on revenue for managed-care HAID invoices', async () => {
    lineQb.getRawOne.mockResolvedValue({
      invoiceCount: '2',
      haidCents: '130000',
      addlCents: '30000',
    })

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => lineQb }),
    }

    const result = await queryVcpPlannerTpaEconomicsActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual({ tpaFitFeeActual: 650, tpaAddlRevenueActual: 150 })
    expect(lineQb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('managed_care_plan IS NOT NULL'),
    )
    expect(lineQb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('EXISTS'),
      expect.objectContaining({ haidTypeCode: 'HAID' }),
    )
    expect(lineQb.andWhere).toHaveBeenCalledWith('CAST(invoice.totalAmountCents AS SIGNED) > 0')
  })

  it('returns nulls when no managed-care HAID invoices', async () => {
    lineQb.getRawOne.mockResolvedValue({
      invoiceCount: '0',
      haidCents: '0',
      addlCents: '0',
    })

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
})
