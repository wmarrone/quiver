import { describe, expect, it } from 'vitest'
import { centsToDollars, dollarsToCents } from '../vcpPlanMoney'

describe('vcpPlanMoney', () => {
  it('round-trips whole dollars through integer cents', () => {
    expect(dollarsToCents(1234)).toBe(123400)
    expect(centsToDollars(123400)).toBe(1234)
    expect(centsToDollars(dollarsToCents(99.4))).toBe(99)
    const rows = [100.2, 200.3, 50]
    const sumCents = rows.reduce((s, d) => s + dollarsToCents(d), 0)
    expect(centsToDollars(sumCents)).toBe(351)
  })
})
