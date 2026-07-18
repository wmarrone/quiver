import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  computeAverageTransactionPriceActual,
  queryVcpPlannerAverageTransactionPriceActuals,
} from '../vcpPlannerAverageTransactionPriceActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

describe('computeAverageTransactionPriceActual', () => {
  it('averages invoice totals to whole USD', () => {
    expect(computeAverageTransactionPriceActual(600000, 3)).toBe(2000)
    expect(computeAverageTransactionPriceActual(250000, 1)).toBe(2500)
  })

  it('returns null when invoice count is zero', () => {
    expect(computeAverageTransactionPriceActual(0, 0)).toBeNull()
    expect(computeAverageTransactionPriceActual(100000, 0)).toBeNull()
  })
})

describe('queryVcpPlannerAverageTransactionPriceActuals', () => {
  let invoiceQb: {
    select: ReturnType<typeof vi.fn>
    addSelect: ReturnType<typeof vi.fn>
    where: ReturnType<typeof vi.fn>
    andWhere: ReturnType<typeof vi.fn>
    getRawOne: ReturnType<typeof vi.fn>
  }

  beforeEach(() => {
    invoiceQb = {
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawOne: vi.fn(),
    }
  })

  it('returns average ATP for qualifying HAID invoices', async () => {
    invoiceQb.getRawOne.mockResolvedValue({
      totalCents: '600000',
      invoiceCount: '3',
      privateTotalCents: '0',
      privateInvoiceCount: '0',
    })

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => invoiceQb }),
    }

    const result = await queryVcpPlannerAverageTransactionPriceActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result.averageTransactionPriceActual).toBe(2000)
    expect(result.privateAverageTransactionPriceActual).toBeNull()
    expect(invoiceQb.where).toHaveBeenCalledWith(
      expect.stringContaining('EXISTS'),
      expect.objectContaining({ haidTypeCode: 'HAID' }),
    )
    expect(invoiceQb.andWhere).toHaveBeenCalledWith('CAST(invoice.totalAmountCents AS SIGNED) > 0')
    expect(invoiceQb.andWhere).toHaveBeenCalledWith(
      '(invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))',
      { excludedStatuses: ['draft', 'canceled'] },
    )
  })

  it('returns null when no qualifying invoices', async () => {
    invoiceQb.getRawOne.mockResolvedValue({
      totalCents: '0',
      invoiceCount: '0',
      privateTotalCents: '0',
      privateInvoiceCount: '0',
    })

    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => invoiceQb }),
    }

    const result = await queryVcpPlannerAverageTransactionPriceActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result.averageTransactionPriceActual).toBeNull()
    expect(result.privateAverageTransactionPriceActual).toBeNull()
  })

  it('computes private ATP excluding managed-care invoices', async () => {
    invoiceQb.getRawOne.mockResolvedValue({
      totalCents: '600000',
      invoiceCount: '3',
      privateTotalCents: '500000',
      privateInvoiceCount: '2',
    })

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => invoiceQb }),
    }

    const result = await queryVcpPlannerAverageTransactionPriceActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result.averageTransactionPriceActual).toBe(2000)
    expect(result.privateAverageTransactionPriceActual).toBe(2500)
    expect(invoiceQb.addSelect).toHaveBeenCalledWith(
      expect.stringContaining('NOT'),
      'privateTotalCents',
    )
  })
})
