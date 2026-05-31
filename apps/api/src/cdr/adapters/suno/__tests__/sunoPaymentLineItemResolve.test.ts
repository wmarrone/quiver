import { describe, expect, it } from 'vitest'
import { resolvePaymentLineItemId } from '../sunoPaymentLineItemResolve'

describe('resolvePaymentLineItemId', () => {
  const lines = [
    { id: '1', type: 'Service', subtype: 'Other', description: 'OtoSet Special Event' },
    { id: '2', type: 'Fee', subtype: 'Other', description: 'Diagnostic Audiogram' },
    { id: '3', type: 'Service', subtype: 'Other', description: 'Follow-up' },
  ]

  it('matches unique line by type and subtype when description empty', () => {
    expect(
      resolvePaymentLineItemId(lines, {
        productType: 'Fee',
        productSubtype: 'Other',
        description: null,
      }),
    ).toBe('2')
  })

  it('matches by type, subtype, and description when provided', () => {
    expect(
      resolvePaymentLineItemId(lines, {
        productType: 'Service',
        productSubtype: 'Other',
        description: 'Follow-up',
      }),
    ).toBe('3')
  })

  it('returns null when ambiguous', () => {
    expect(
      resolvePaymentLineItemId(lines, {
        productType: 'Service',
        productSubtype: 'Other',
        description: null,
      }),
    ).toBeNull()
  })

  it('returns null for Multiple/Multiple with no matching lines', () => {
    expect(
      resolvePaymentLineItemId(lines, {
        productType: 'Multiple',
        productSubtype: 'Multiple',
        description: null,
      }),
    ).toBeNull()
  })
})
