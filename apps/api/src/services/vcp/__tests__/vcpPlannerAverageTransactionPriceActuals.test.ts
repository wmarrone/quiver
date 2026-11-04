import { describe, expect, it, vi } from 'vitest'
import {
  computeAverageTransactionPriceActual,
  queryVcpPlannerAverageTransactionPriceActuals,
} from '../vcpPlannerAverageTransactionPriceActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

function atpSource(rows: Array<Record<string, number>>) {
  return { query: vi.fn().mockResolvedValue(rows) }
}

describe('computeAverageTransactionPriceActual', () => {
  it('rounds the pooled share to whole USD', () => {
    expect(computeAverageTransactionPriceActual(600000, 3)).toBe(2000)
    expect(computeAverageTransactionPriceActual(250000, 1)).toBe(2500)
  })

  it('returns null when the pooled share is not positive', () => {
    expect(computeAverageTransactionPriceActual(0, 0)).toBeNull()
    expect(computeAverageTransactionPriceActual(100000, 0)).toBeNull()
    expect(computeAverageTransactionPriceActual(100000, -1)).toBeNull()
  })
})

describe('queryVcpPlannerAverageTransactionPriceActuals', () => {
  const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

  it('returns average ATP for qualifying HAID invoices', async () => {
    const dataSource = atpSource([
      { locationId: 1, haidQty: 1, netCents: 200000, dq: 1, managedCare: 1 },
      { locationId: 1, haidQty: 1, netCents: 200000, dq: 1, managedCare: 1 },
      { locationId: 1, haidQty: 1, netCents: 200000, dq: 1, managedCare: 1 },
    ])
    const result = await queryVcpPlannerAverageTransactionPriceActuals(dataSource as never, {
      orgIds: [10],
      window,
    })
    expect(result.averageTransactionPriceActual).toBe(2000)
    expect(result.privateAverageTransactionPriceActual).toBeNull()
    expect(String(dataSource.query.mock.calls[0]?.[0])).toContain('haidQty')
  })

  it('returns null when no qualifying invoices', async () => {
    const result = await queryVcpPlannerAverageTransactionPriceActuals(atpSource([]) as never, {
      orgIds: [10],
      window,
    })
    expect(result.averageTransactionPriceActual).toBeNull()
    expect(result.privateAverageTransactionPriceActual).toBeNull()
  })

  it('computes private ATP excluding managed-care invoices', async () => {
    const dataSource = atpSource([
      { locationId: 1, haidQty: 1, netCents: 100000, dq: 1, managedCare: 1 },
      { locationId: 1, haidQty: 1, netCents: 250000, dq: 1, managedCare: 0 },
      { locationId: 1, haidQty: 1, netCents: 250000, dq: 1, managedCare: 0 },
    ])
    const result = await queryVcpPlannerAverageTransactionPriceActuals(dataSource as never, {
      orgIds: [10],
      window,
    })
    expect(result.averageTransactionPriceActual).toBe(2000)
    expect(result.privateAverageTransactionPriceActual).toBe(2500)
  })

  it('pools ATP numerators and shares across locations', async () => {
    const dataSource = atpSource([
      { locationId: 1, haidQty: 1, netCents: 100000, dq: 1, managedCare: 0 },
      { locationId: 2, haidQty: 1, netCents: 400000, dq: 1, managedCare: 0 },
      { locationId: 2, haidQty: 1, netCents: 100000, dq: 1, managedCare: 1 },
    ])
    const result = await queryVcpPlannerAverageTransactionPriceActuals(dataSource as never, {
      orgIds: [10],
      window,
    })
    expect(result.averageTransactionPriceActual).toBe(2000)
    expect(result.privateAverageTransactionPriceActual).toBe(2500)
  })
})
