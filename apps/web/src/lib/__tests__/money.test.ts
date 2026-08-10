import { describe, expect, it } from 'vitest'
import { centsToDollarsInput, parseOptionalDollarsToCents } from '../money'

describe('parseOptionalDollarsToCents', () => {
  it('maps empty to null', () => {
    expect(parseOptionalDollarsToCents(undefined)).toEqual({ ok: true, cents: null })
    expect(parseOptionalDollarsToCents('')).toEqual({ ok: true, cents: null })
    expect(parseOptionalDollarsToCents('  ')).toEqual({ ok: true, cents: null })
  })

  it('round-trips common dollar amounts without float', () => {
    expect(parseOptionalDollarsToCents('150.50')).toEqual({ ok: true, cents: '15050' })
    expect(parseOptionalDollarsToCents('19.99')).toEqual({ ok: true, cents: '1999' })
    expect(parseOptionalDollarsToCents('10')).toEqual({ ok: true, cents: '1000' })
    expect(parseOptionalDollarsToCents('0.01')).toEqual({ ok: true, cents: '1' })
    expect(parseOptionalDollarsToCents('10.2')).toEqual({ ok: true, cents: '1020' })
  })

  it('accepts negatives (credits)', () => {
    expect(parseOptionalDollarsToCents('-100')).toEqual({ ok: true, cents: '-10000' })
    expect(parseOptionalDollarsToCents('-12.5')).toEqual({ ok: true, cents: '-1250' })
  })

  it('rejects more than 2 decimal places', () => {
    const r = parseOptionalDollarsToCents('1.005')
    expect(r.ok).toBe(false)
  })

  it('rejects non-numeric input', () => {
    expect(parseOptionalDollarsToCents('abc').ok).toBe(false)
  })
})

describe('centsToDollarsInput', () => {
  it('formats cents for inputs', () => {
    expect(centsToDollarsInput(null)).toBe('')
    expect(centsToDollarsInput('15050')).toBe('150.5')
    expect(centsToDollarsInput('1999')).toBe('19.99')
    expect(centsToDollarsInput('1000')).toBe('10')
    expect(centsToDollarsInput('1')).toBe('0.01')
    expect(centsToDollarsInput('-1250')).toBe('-12.5')
  })

  it('round-trips with parseOptionalDollarsToCents', () => {
    for (const cents of ['15050', '1999', '1', '-10000', '0']) {
      const dollars = centsToDollarsInput(cents)
      const parsed = parseOptionalDollarsToCents(dollars)
      expect(parsed).toEqual({ ok: true, cents })
    }
  })
})
