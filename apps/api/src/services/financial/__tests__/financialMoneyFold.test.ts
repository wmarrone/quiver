import { describe, expect, it } from 'vitest'
import { netDeliveredCents } from '../financialMoneyFold'

describe('netDeliveredCents', () => {
  it('adds signed same-month adjustments without taking abs', () => {
    expect(netDeliveredCents('1000', '-200')).toBe('800')
    expect(netDeliveredCents('1000', '200')).toBe('1200')
  })
})
