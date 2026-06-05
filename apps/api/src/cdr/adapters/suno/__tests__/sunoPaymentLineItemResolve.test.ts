import { describe, expect, it } from 'vitest'
import { resolvePaymentLineItemId } from '../sunoPaymentLineItemResolve'

describe('resolvePaymentLineItemId', () => {
  const lines = [
    {
      id: '1',
      typeCode: 'SVC',
      subtypeCode: 'OTHR',
      description: 'OtoSet Special Event',
    },
    {
      id: '2',
      typeCode: 'FEE',
      subtypeCode: 'OTHR',
      description: 'Diagnostic Audiogram',
    },
    {
      id: '3',
      typeCode: 'SVC',
      subtypeCode: 'OTHR',
      description: 'Follow-up',
    },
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
