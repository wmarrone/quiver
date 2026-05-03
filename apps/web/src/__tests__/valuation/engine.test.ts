import { computeValuationTableRows, buildEngine, round2 } from '@/lib/valuation/engine'
import { defaultPnlSummaryState } from '@/lib/valuation/pnlSummary'
import { buildValuationInput } from '@/lib/valuation/valuationInput'
import { profileForSize } from '@quiver/types'
import type { Overrides } from '@quiver/types'
import { describe, expect, it } from 'vitest'

function newEngine(
  overrides: Overrides = {},
  locationSize: 'small' | 'large' | 'multi' = 'small',
  locationCount = 1,
) {
  return buildEngine(buildValuationInput(locationSize, locationCount, overrides))
}

describe('buildEngine', () => {
  it('matches golden small-clinic revenue components (no overrides)', () => {
    const e = newEngine()
    expect(e.assumption('patients_per_month')).toBe(8)
    expect(e.monthly('ha_sales')).toBeCloseTo(8 * 2700 * 0.9 * 2, 6)
    expect(e.monthly('ha_sales')).toBeCloseTo(38880, 6)
    expect(e.getTotalRevenue()).toBeCloseTo(43490.64, 2)
  })

  it('matches HA COGS monthly for small defaults', () => {
    const e = newEngine()
    expect(e.monthly('ha_cogs')).toBeCloseTo(10080, 6)
    expect(e.getTotalCogs()).toBeGreaterThan(10000)
  })

  it('does not multiply ASP, HA COGS unit, or dispense fee by locationCount in multi', () => {
    const e = newEngine({}, 'multi', 10)
    expect(e.assumption('ha_asp')).toBe(2175)
    expect(e.assumption('ha_cogs_per_unit')).toBe(670)
    expect(e.assumption('tpa_dispense_fee')).toBe(425)
    expect(e.assumption('patients_per_month')).toBe(120)
  })

  it('salary monthly is annual / 12 for provider', () => {
    const e = newEngine()
    expect(e.roleAnnualSalary('provider')).toBe(55000)
    expect(e.roleMonthlySalary('provider')).toBeCloseTo(55000 / 12, 6)
  })

  it('defaultPnlSummaryState uses catalog 49/50 percents', () => {
    const e = newEngine()
    const state = defaultPnlSummaryState(e)
    expect(state.improvement.revenueImprovementPct).toBe(10)
    expect(state.proForma.cogsPct).toBe(18.2)
    const ar = e.getTotalRevenue() * 12
    expect(state.improvement.revenueDelta).toBeCloseTo((ar * 10) / 100, 2)
    expect(state.proForma.cogs).toBeCloseTo(
      round2((18.2 * (ar + state.improvement.revenueDelta)) / 100),
      2,
    )
  })

  it('computeValuationTableRows uses pre-acquisition EBITDA × multiple', () => {
    const e = newEngine()
    const annualRevenue = e.getTotalRevenue() * 12
    const annualCogs = e.getTotalCogs() * 12
    const opex =
      e.getTotalPayroll() * 12 +
      e.getTotalMarketing() * 12 +
      e.getTotalRent() * 12 +
      e.getOtherExpenses() * 12
    const ebitda = annualRevenue - annualCogs - opex
    const pnl = defaultPnlSummaryState(e)
    const improveRevenue = pnl.improvement.revenueDelta
    const pfCogs = pnl.proForma.cogs
    const pfEbitda = annualRevenue + improveRevenue - pfCogs - opex
    const rows = computeValuationTableRows([5, 6], ebitda, pfEbitda, annualRevenue, improveRevenue)
    expect(rows[0]!.purchase).toBeCloseTo(ebitda * 5, 2)
    expect(rows[1]!.purchase).toBeCloseTo(ebitda * 6, 2)
  })

  it('monthly covers payroll commissions (commissions_total)', () => {
    const e = newEngine()
    const v = e.monthly('commissions_total')
    expect(v).toBeGreaterThan(0)
  })

  it('large clinic defaults scale patients and ASP', () => {
    const e = newEngine({}, 'large', 1)
    const small = newEngine({}, 'small', 1)
    expect(e.assumption('patients_per_month')).toBe(12)
    expect(e.assumption('ha_asp')).toBe(2175)
    expect(e.getTotalRevenue()).toBeGreaterThan(small.getTotalRevenue())
    expect(e.getTotalCogs()).toBeGreaterThan(0)
  })

  it('multi rollup scales total revenue vs single large clinic', () => {
    const large = newEngine({}, 'large', 1)
    const multi = newEngine({}, 'multi', 10)
    expect(multi.getTotalRevenue()).toBeGreaterThan(large.getTotalRevenue() * 5)
  })

  it('six total functions match sum of line items (small defaults)', () => {
    const e = newEngine()
    expect(e.getTotalMarketing()).toBeCloseTo(
      e.monthly('digital_marketing') +
        e.monthly('newspaper_marketing') +
        e.monthly('seminars_marketing') +
        e.monthly('google_reviews_marketing'),
      6,
    )
    expect(e.getTotalRent()).toBeCloseTo(
      e.monthly('rent_cam') + e.monthly('utilities') + e.monthly('telephone_internet'),
      6,
    )
    let other = 0
    const codes = [
      'accounting',
      'legal',
      'bad_debt',
      'bank_fee',
      'charities_contributions',
      'computer_web_services',
      'credit_card_fees',
      'dues_subscription',
      'entertainment_meals',
      'insurance_liability',
      'insurance_workers_comp',
      'travel_lodging',
      'office_expense',
      'postage_shipping',
      'repairs_maintenance',
      'taxes_licenses',
    ] as const
    for (const c of codes) other += e.monthly(c)
    expect(e.getOtherExpenses()).toBeCloseTo(other, 6)
  })

  it('payroll taxes include tech salary base when tech annual is non-zero', () => {
    const noTech = newEngine({}, 'small', 1)
    const withTech = newEngine({ roles: { tech: { annualSalary: 12_000 } } }, 'small', 1)
    expect(withTech.monthly('payroll_taxes')).toBeGreaterThan(noTech.monthly('payroll_taxes'))
    expect(withTech.monthly('health_insurance')).toBeGreaterThan(noTech.monthly('health_insurance'))
  })

  it('margin line items 41, 44, 47, 45', () => {
    const e = newEngine()
    expect(e.assumption('binaural_rate_pct')).toBe(90)
    expect(e.assumption('tpa_binaural_rate_pct')).toBe(100)
    expect(e.monthly('ha_gross_margin_pct')).toBeCloseTo(((2700 - 700) / 2700) * 100, 4)
    const tr = e.getTotalRevenue()
    const tc = e.getTotalCogs()
    expect(e.monthly('gross_margin_pct')).toBeCloseTo(((tr - tc) / tr) * 100, 4)
  })

  it('computeValuationTableRows for default six multiples', () => {
    const e = newEngine()
    const annualRevenue = e.getTotalRevenue() * 12
    const annualCogs = e.getTotalCogs() * 12
    const opex =
      e.getTotalPayroll() * 12 +
      e.getTotalMarketing() * 12 +
      e.getTotalRent() * 12 +
      e.getOtherExpenses() * 12
    const ebitda = annualRevenue - annualCogs - opex
    const pnl = defaultPnlSummaryState(e)
    const rows = computeValuationTableRows(
      [5, 6, 7, 8, 9, 10],
      ebitda,
      annualRevenue + pnl.improvement.revenueDelta - pnl.proForma.cogs - opex,
      annualRevenue,
      pnl.improvement.revenueDelta,
    )
    expect(rows).toHaveLength(6)
    expect(rows[5]!.epa).toBe(10)
    expect(rows[5]!.purchase).toBeCloseTo(ebitda * 10, 2)
  })

  it('multi: provider annual salary scales by locationCount from defaults', () => {
    const e = newEngine({}, 'multi', 10)
    expect(e.roleAnnualSalary('provider')).toBe(700_000)
  })

  it('multi: explicit annual salary override is not multiplied by locationCount', () => {
    const e = newEngine({ roles: { provider: { annualSalary: 80_000 } } }, 'multi', 10)
    expect(e.roleAnnualSalary('provider')).toBe(80_000)
  })

  it('multi: explicit override equal to large default is not multiplied (presence-based)', () => {
    const largeDefault = profileForSize('large').roles.provider.annualSalary
    const e = newEngine({ roles: { provider: { annualSalary: largeDefault } } }, 'multi', 10)
    expect(e.roleAnnualSalary('provider')).toBe(largeDefault)
  })

  describe('directed computeMonthly', () => {
    it('battery_sales: rate % of ha_sales', () => {
      const e = newEngine()
      expect(e.monthly('battery_sales')).toBeCloseTo(
        (e.monthly('ha_sales') * e.rate('battery_sales')) / 100,
        6,
      )
    })

    it('accessory_sales: rate % of ha_sales', () => {
      const e = newEngine()
      expect(e.monthly('accessory_sales')).toBeCloseTo(
        (e.monthly('ha_sales') * e.rate('accessory_sales')) / 100,
        6,
      )
    })

    it('shipping_cogs: rate % of HA COGS dollars', () => {
      const e = newEngine()
      expect(e.monthly('shipping_cogs')).toBeCloseTo(
        (e.monthly('ha_cogs') * e.rate('shipping_cogs')) / 100,
        6,
      )
    })

    it('tpa_service: tpa patients * dispense fee * binaural% * 2', () => {
      const e = newEngine()
      const v = 3 * 425 * (100 / 100) * 2
      expect(e.monthly('tpa_service')).toBeCloseTo(v, 6)
    })

    it('payroll_taxes: rate % of total monthly salaries', () => {
      const e = newEngine()
      const totalSalaries =
        e.roleMonthlySalary('provider') +
        e.roleMonthlySalary('tech') +
        e.roleMonthlySalary('office_manager')
      expect(e.monthly('payroll_taxes')).toBeCloseTo(
        (totalSalaries * e.rate('payroll_taxes')) / 100,
        6,
      )
    })

    it('health_insurance: rate % of total monthly salaries', () => {
      const e = newEngine()
      const totalSalaries =
        e.roleMonthlySalary('provider') +
        e.roleMonthlySalary('tech') +
        e.roleMonthlySalary('office_manager')
      expect(e.monthly('health_insurance')).toBeCloseTo(
        (totalSalaries * e.rate('health_insurance')) / 100,
        6,
      )
    })

    it('rent_cam: exact fixed amount from profile', () => {
      const small = newEngine({}, 'small', 1)
      expect(small.monthly('rent_cam')).toBe(2800)
    })

    it('provider_commission: role commission % of total revenue', () => {
      const e = newEngine()
      expect(e.monthly('provider_commission')).toBeCloseTo(
        (e.getTotalRevenue() * e.roleCommissionPct('provider')) / 100,
        6,
      )
    })

    it('commissions_total: sum of three role commissions', () => {
      const e = newEngine()
      expect(e.monthly('commissions_total')).toBeCloseTo(
        e.monthly('provider_commission') +
          e.monthly('tech_commission') +
          e.monthly('office_commission'),
        6,
      )
    })
  })

  describe('scalesWithLocations', () => {
    it('multi: fixed_amount rent_cam scales by locationCount without override', () => {
      const single = newEngine({}, 'large', 1)
      const multi10 = newEngine({}, 'multi', 10)
      expect(multi10.monthly('rent_cam')).toBeCloseTo(single.monthly('rent_cam') * 10, 6)
    })

    it('multi: fixed_amount override is NOT scaled by locationCount', () => {
      const m = newEngine({ fixed: { rent_cam: 4000 } }, 'multi', 10)
      expect(m.monthly('rent_cam')).toBe(4000)
    })

    it('multi: ha_asp (scalesWithLocations=false) does not scale', () => {
      const e = newEngine({}, 'multi', 10)
      expect(e.assumption('ha_asp')).toBe(profileForSize('large').assumptions.ha_asp)
    })
  })
})
