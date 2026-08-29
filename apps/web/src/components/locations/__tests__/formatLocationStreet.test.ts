import { formatLocationStreet } from '@/components/locations/formatLocationStreet'
import { describe, expect, it } from 'vitest'

describe('formatLocationStreet', () => {
  it('joins both street lines', () => {
    expect(
      formatLocationStreet({ addressLine1: '100 Main St', addressLine2: 'Suite 2' }),
    ).toBe('100 Main St, Suite 2')
  })

  it('returns line 1 only when line 2 is empty', () => {
    expect(formatLocationStreet({ addressLine1: '100 Main St', addressLine2: null })).toBe(
      '100 Main St',
    )
    expect(formatLocationStreet({ addressLine1: '100 Main St', addressLine2: '  ' })).toBe(
      '100 Main St',
    )
  })

  it('returns line 2 only when line 1 is empty', () => {
    expect(formatLocationStreet({ addressLine1: null, addressLine2: 'Suite 2' })).toBe('Suite 2')
  })

  it('returns an em dash when both lines are empty or whitespace', () => {
    expect(formatLocationStreet({ addressLine1: null, addressLine2: null })).toBe('—')
    expect(formatLocationStreet({ addressLine1: '', addressLine2: '   ' })).toBe('—')
  })
})
