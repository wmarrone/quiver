import {
  computeValuationTableRows,
  createValuationEngine,
  defaultPnlSummaryDeltas,
  round2,
} from '@/lib/valuation/engine'
import { VALUATION_PARAMETER_CATALOG } from '@quiver/types'
import { describe, expect, it } from 'vitest'

function engine(
  overrides: Record<number, number> = {},
  locationSize: 'small' | 'large' | 'multi' = 'small',
  locationCount = 1,
) {
  return createValuationEngine({
    parameters: VALUATION_PARAMETER_CATALOG,
    overrides,
    locationSize,
    locationCount,
  })
}

describe('createValuationEngine', () => {
  it('matches golden small-clinic revenue components (no overrides)', () => {
    const e = engine()
    expect(e.getValue(40)).toBe(8)
    expect(e.calculateMonthlyValue(1)).toBeCloseTo(8 * 2700 * 0.9 * 2, 6)
    expect(e.calculateMonthlyValue(1)).toBeCloseTo(38880, 6)
    expect(e.getTotalRevenue()).toBeCloseTo(43490.64, 2)
  })

  it('matches HA COGS (HARevnue) monthly for small defaults', () => {
    const e = engine()
    expect(e.calculateMonthlyValue(7)).toBeCloseTo(10080, 6)
    expect(e.getTotalCogs()).toBeGreaterThan(10000)
  })

  it('does not multiply ASP (42), HA COGS unit (43), or dispense fee (48) by locationCount in multi', () => {
    const e = engine({}, 'multi', 10)
    expect(e.getValue(42, true)).toBe(2175)
    expect(e.getValue(43, true)).toBe(670)
    expect(e.getValue(48, true)).toBe(425)
    expect(e.getValue(40)).toBe(120) // 12 patients * 10
  })

  it('salary monthly is annual / 12 for provider (51)', () => {
    const e = engine()
    expect(e.getSalaryAnnualValue(51)).toBe(55000)
    expect(e.getSalaryMonthlyValue(51)).toBeCloseTo(55000 / 12, 6)
  })

  it('defaultPnlSummaryDeltas uses catalog 49/50 percents', () => {
    const deltas = defaultPnlSummaryDeltas({
      parameters: VALUATION_PARAMETER_CATALOG,
      overrides: {},
      locationSize: 'small',
      locationCount: 1,
    })
    expect(deltas[10]).toBe(10)
    expect(deltas[12]).toBe(18.2)
    const e = engine()
    const ar = e.getTotalRevenue() * 12
    expect(deltas[1]).toBeCloseTo((ar * 10) / 100, 2)
    expect(deltas[2]).toBeCloseTo(round2((18.2 * (ar + deltas[1])) / 100), 2)
  })

  it('computeValuationTableRows uses pre-acquisition EBITDA × multiple', () => {
    const e = engine()
    const annualRevenue = e.getTotalRevenue() * 12
    const annualCogs = e.getTotalCogs() * 12
    const opex =
      e.getTotalPayroll() * 12 +
      e.getTotalMarketing() * 12 +
      e.getTotalRent() * 12 +
      e.getOtherExpenses() * 12
    const ebitda = annualRevenue - annualCogs - opex
    const pnl = defaultPnlSummaryDeltas({
      parameters: VALUATION_PARAMETER_CATALOG,
      overrides: {},
      locationSize: 'small',
      locationCount: 1,
    })
    const improveRevenue = pnl[1]
    const pfCogs = pnl[2]
    const pfEbitda = annualRevenue + improveRevenue - pfCogs - opex
    const rows = computeValuationTableRows([5, 6], ebitda, pfEbitda, annualRevenue, improveRevenue)
    expect(rows[0]!.purchase).toBeCloseTo(ebitda * 5, 2)
    expect(rows[1]!.purchase).toBeCloseTo(ebitda * 6, 2)
  })

  it('calculateMonthlyValue covers payroll commissions (15)', () => {
    const e = engine()
    const v = e.calculateMonthlyValue(15)
    expect(v).toBeGreaterThan(0)
  })

  it('large clinic defaults scale patients and ASP', () => {
    const e = engine({}, 'large', 1)
    const small = engine({}, 'small', 1)
    expect(e.getValue(40)).toBe(12)
    expect(e.getValue(42, true)).toBe(2175)
    expect(e.getTotalRevenue()).toBeGreaterThan(small.getTotalRevenue())
    expect(e.getTotalCogs()).toBeGreaterThan(0)
  })

  it('multi rollup scales total revenue vs single large clinic', () => {
    const large = engine({}, 'large', 1)
    const multi = engine({}, 'multi', 10)
    expect(multi.getTotalRevenue()).toBeGreaterThan(large.getTotalRevenue() * 5)
  })

  it('six total functions match sum of line items (small defaults)', () => {
    const e = engine()
    expect(e.getTotalMarketing()).toBeCloseTo(
      e.getValue(17) + e.getValue(18) + e.getValue(19) + e.getValue(20),
      6,
    )
    expect(e.getTotalRent()).toBeCloseTo(e.getValue(21) + e.getValue(22) + e.getValue(23), 6)
    let other = 0
    for (let i = 24; i <= 39; i++) other += e.getValue(i)
    expect(e.getOtherExpenses()).toBeCloseTo(other, 6)
  })

  it('cases 14/16 include tech salary base when tech annual is non-zero', () => {
    const noTech = engine({}, 'small', 1)
    const withTech = engine({ 53: 12_000 }, 'small', 1)
    expect(withTech.calculateMonthlyValue(14)).toBeGreaterThan(noTech.calculateMonthlyValue(14))
    expect(withTech.calculateMonthlyValue(16)).toBeGreaterThan(noTech.calculateMonthlyValue(16))
  })

  it('calculateMonthlyValue for 41, 44, 45, 47 (percent / margin paths)', () => {
    const e = engine()
    expect(e.calculateMonthlyValue(41)).toBe(90)
    expect(e.calculateMonthlyValue(47)).toBe(100)
    expect(e.calculateMonthlyValue(44)).toBeCloseTo(((2700 - 700) / 2700) * 100, 4)
    const tr = e.getTotalRevenue()
    const tc = e.getTotalCogs()
    expect(e.calculateMonthlyValue(45)).toBeCloseTo(((tr - tc) / tr) * 100, 4)
  })

  it('computeValuationTableRows for default six multiples', () => {
    const e = engine()
    const annualRevenue = e.getTotalRevenue() * 12
    const annualCogs = e.getTotalCogs() * 12
    const opex =
      e.getTotalPayroll() * 12 +
      e.getTotalMarketing() * 12 +
      e.getTotalRent() * 12 +
      e.getOtherExpenses() * 12
    const ebitda = annualRevenue - annualCogs - opex
    const pnl = defaultPnlSummaryDeltas({
      parameters: VALUATION_PARAMETER_CATALOG,
      overrides: {},
      locationSize: 'small',
      locationCount: 1,
    })
    const rows = computeValuationTableRows(
      [5, 6, 7, 8, 9, 10],
      ebitda,
      annualRevenue + pnl[1] - pnl[2] - opex,
      annualRevenue,
      pnl[1],
    )
    expect(rows).toHaveLength(6)
    expect(rows[5]!.epa).toBe(10)
    expect(rows[5]!.purchase).toBeCloseTo(ebitda * 10, 2)
  })

  it('getSalaryAnnualValue multi: defaults scale by locationCount', () => {
    const e = engine({}, 'multi', 10)
    expect(e.getSalaryAnnualValue(51)).toBe(700_000)
  })

  it('getSalaryAnnualValue multi: user override not multiplied when different from large default', () => {
    const e = engine({ 51: 80_000 }, 'multi', 10)
    expect(e.getSalaryAnnualValue(51)).toBe(80_000)
  })
})
