import { describe, expect, it } from 'vitest'
import {
  formatRelativeChangePct,
  formatUsdCompactFromCents,
  formatUsdFromCents,
  relativeChange,
  relativeChangeTone,
} from '../format'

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

describe('relativeChange', () => {
  it('formats plan-vs-baseline relative change', () => {
    expect(relativeChange(/* baseline */ 2_700_000, /* plan */ 2_847_696)).toBeCloseTo(
      (2_847_696 - 2_700_000) / 2_700_000,
    )
    expect(relativeChange(100, 80)).toBeCloseTo(-0.2)
    expect(formatRelativeChangePct(0.2)).toBe('+20%')
    expect(formatRelativeChangePct(-0.125)).toBe('−12%')
    expect(formatRelativeChangePct(-0.126)).toBe('−13%')
    expect(formatRelativeChangePct(0.001)).toBe('0%')
    expect(relativeChangeTone(0.2)).toBe('up')
    expect(relativeChangeTone(-0.1)).toBe('down')
  })
})
