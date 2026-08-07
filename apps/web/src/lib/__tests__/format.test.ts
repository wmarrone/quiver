import { describe, expect, it } from 'vitest'
import { formatUsdCompactFromCents, formatUsdFromCents } from '../format'

describe('formatUsdFromCents', () => {
  it('formats positive cents as currency', () => {
    expect(formatUsdFromCents('15050')).toBe('$150.50')
    expect(formatUsdFromCents(4900)).toBe('$49.00')
  })

  it('preserves sign for negative cents', () => {
    expect(formatUsdFromCents('-4900')).toBe('-$49.00')
    expect(formatUsdFromCents(-1250)).toBe('-$12.50')
  })

  it('returns em dash for nullish or invalid', () => {
    expect(formatUsdFromCents(null)).toBe('—')
    expect(formatUsdFromCents('')).toBe('—')
    expect(formatUsdFromCents('abc')).toBe('—')
  })
})

describe('formatUsdCompactFromCents', () => {
  it('preserves sign for negative compact amounts', () => {
    // 12_000_000 cents = $120,000 → compact $120k
    expect(formatUsdCompactFromCents(-12_000_000)).toBe('-$120k')
    expect(formatUsdCompactFromCents('-50000')).toBe('-$500')
  })
})
