import { describe, expect, it } from 'vitest'
import {
  MONEY_CENTS_MAX,
  moneyCentsField,
  optionalDollarFormField,
  optionalNullableMoneyCents,
} from '../schemas/_fields.js'

describe('moneyCentsField', () => {
  it('accepts integer number and outputs digit string', () => {
    const r = moneyCentsField.safeParse(15050)
    expect(r.success).toBe(true)
    if (r.success) expect(r.data).toBe('15050')
  })

  it('accepts digit string and normalizes leading zeros via BigInt', () => {
    const r = moneyCentsField.safeParse('00100')
    expect(r.success).toBe(true)
    if (r.success) expect(r.data).toBe('100')
  })

  it('accepts negative integers (credits / refunds)', () => {
    expect(moneyCentsField.safeParse(-4900).success).toBe(true)
    const r = moneyCentsField.safeParse('-4900')
    expect(r.success).toBe(true)
    if (r.success) expect(r.data).toBe('-4900')
    const normalized = moneyCentsField.safeParse('-00100')
    expect(normalized.success).toBe(true)
    if (normalized.success) expect(normalized.data).toBe('-100')
  })

  it('rejects non-integer numbers', () => {
    expect(moneyCentsField.safeParse(1.5).success).toBe(false)
  })

  it('rejects values outside the former decimal(12,2) absolute ceiling', () => {
    expect(moneyCentsField.safeParse(MONEY_CENTS_MAX).success).toBe(true)
    expect(moneyCentsField.safeParse(-MONEY_CENTS_MAX).success).toBe(true)
    expect(moneyCentsField.safeParse(MONEY_CENTS_MAX + 1).success).toBe(false)
    expect(moneyCentsField.safeParse(-(MONEY_CENTS_MAX + 1)).success).toBe(false)
    expect(moneyCentsField.safeParse(String(MONEY_CENTS_MAX + 1)).success).toBe(false)
    expect(moneyCentsField.safeParse(`-${MONEY_CENTS_MAX + 1}`).success).toBe(false)
  })

  it('optionalNullableMoneyCents accepts null and omitted', () => {
    expect(optionalNullableMoneyCents.safeParse(null).success).toBe(true)
    expect(optionalNullableMoneyCents.safeParse(undefined).success).toBe(true)
  })
})

describe('optionalDollarFormField', () => {
  it('accepts empty, omitted, and signed dollars with ≤2 decimals', () => {
    expect(optionalDollarFormField.safeParse(undefined).success).toBe(true)
    expect(optionalDollarFormField.safeParse('').success).toBe(true)
    expect(optionalDollarFormField.safeParse('  ').success).toBe(true)
    expect(optionalDollarFormField.safeParse('150.50').success).toBe(true)
    expect(optionalDollarFormField.safeParse('-12.5').success).toBe(true)
    expect(optionalDollarFormField.safeParse('10').success).toBe(true)
  })

  it('rejects more than 2 decimals or over ceiling', () => {
    expect(optionalDollarFormField.safeParse('1.005').success).toBe(false)
    expect(optionalDollarFormField.safeParse('abc').success).toBe(false)
    expect(optionalDollarFormField.safeParse('1000000000').success).toBe(false)
  })
})
