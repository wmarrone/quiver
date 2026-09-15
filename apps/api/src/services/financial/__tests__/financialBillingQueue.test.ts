import { describe, expect, it } from 'vitest'
import { foldBillingQueueByLocation, isFinancialBillingQueueStatus } from '../financialBillingQueue'

describe('financial billing queue fold', () => {
  it('includes ready_to_bill and in_billing; drops completed with unpaid balance; groups by location not day', () => {
    expect(isFinancialBillingQueueStatus('ready_to_bill')).toBe(true)
    expect(isFinancialBillingQueueStatus('in_billing')).toBe(true)
    expect(isFinancialBillingQueueStatus('completed')).toBe(false)

    const folded = foldBillingQueueByLocation([
      {
        locationId: 11,
        status: 'ready_to_bill',
        invoiceId: 'a',
        cents: 1000,
      },
      {
        locationId: 11,
        status: 'ready_to_bill',
        invoiceId: 'b',
        cents: 500,
      },
      {
        locationId: 11,
        status: 'completed',
        invoiceId: 'c',
        cents: 9999,
      },
      {
        locationId: 12,
        status: 'in_billing',
        invoiceId: 'd',
        cents: 250,
      },
    ])

    const loc11 = folded.find((r) => r.locationId === 11)
    const loc12 = folded.find((r) => r.locationId === 12)
    expect(loc11).toEqual({ locationId: 11, invoiceCount: 2, invoicedCents: 1500 })
    expect(loc12).toEqual({ locationId: 12, invoiceCount: 1, invoicedCents: 250 })
    expect(folded).toHaveLength(2)
    expect(folded.every((r) => r.invoicedCents !== 9999)).toBe(true)
  })
})
