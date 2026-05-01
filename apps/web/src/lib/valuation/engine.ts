import type { AssumptionCode, PnlSummaryState } from '@quiver/types'
import { ASSUMPTION_META } from '@quiver/types'
import type { LineItemCode, LineItemComputeContext } from '@quiver/types'
import {
  COGS_LINE_CODES,
  LINE_ITEMS_BY_CODE,
  OTHER_OPEX_CODES,
  REVENUE_LINE_CODES,
} from '@quiver/types'
import type { Overrides, SizeProfile } from '@quiver/types'
import type { RoleCode } from '@quiver/types'

export function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10
}

export interface ValuationInput {
  /** Base profile column: `small`, or `large` for both large and multi rollups. */
  size: 'small' | 'large'
  locationCount: number
  isMultiRollup: boolean
  profile: SizeProfile
  overrides: Overrides
}

export function buildEngine(input: ValuationInput) {
  const memoLine = new Map<LineItemCode, number>()

  function assumption(code: AssumptionCode): number {
    const meta = ASSUMPTION_META[code]
    const defVal = input.profile.assumptions[code]
    const hasOver = input.overrides.assumptions?.[code] !== undefined
    let v = hasOver ? input.overrides.assumptions![code]! : defVal
    if (input.isMultiRollup && meta.scalesWithLocations && !hasOver) {
      v *= input.locationCount
    }
    return v
  }

  function roleCommissionPct(role: RoleCode): number {
    const has = input.overrides.roles?.[role]?.commissionPct !== undefined
    return has
      ? input.overrides.roles![role]!.commissionPct!
      : input.profile.roles[role].commissionPct
  }

  function roleAnnualSalary(role: RoleCode): number {
    const has = input.overrides.roles?.[role]?.annualSalary !== undefined
    let v = has
      ? input.overrides.roles![role]!.annualSalary!
      : input.profile.roles[role].annualSalary
    if (input.isMultiRollup && !has) {
      v *= input.locationCount
    }
    return v
  }

  function roleMonthlySalary(role: RoleCode): number {
    return roleAnnualSalary(role) / 12
  }

  function rate(code: LineItemCode): number {
    if (
      code === 'provider_commission' ||
      code === 'tech_commission' ||
      code === 'office_commission'
    ) {
      const role: RoleCode =
        code === 'provider_commission'
          ? 'provider'
          : code === 'tech_commission'
            ? 'tech'
            : 'office_manager'
      return roleCommissionPct(role)
    }
    const hasOver = input.overrides.rates?.[code] !== undefined
    return hasOver ? input.overrides.rates![code]! : (input.profile.rates[code] ?? 0)
  }

  function fixed(code: LineItemCode): number {
    const def = LINE_ITEMS_BY_CODE[code]
    const defVal = input.profile.fixed[code] ?? 0
    const hasOver = input.overrides.fixed?.[code] !== undefined
    let v = hasOver ? input.overrides.fixed![code]! : defVal
    if (input.isMultiRollup && def.scalesWithLocations && !hasOver) {
      v *= input.locationCount
    }
    return v
  }

  function totalMonthlySalaries(): number {
    return (
      roleMonthlySalary('provider') +
      roleMonthlySalary('tech') +
      roleMonthlySalary('office_manager')
    )
  }

  function lineItem(code: LineItemCode): number {
    if (memoLine.has(code)) return memoLine.get(code)!
    const def = LINE_ITEMS_BY_CODE[code]
    const ctx: LineItemComputeContext = {
      assumption,
      rate,
      fixed,
      lineItem,
      totalMonthlyRevenue,
      totalMonthlyCogs,
      totalMonthlySalaries,
      roleMonthlySalary,
      roleCommissionPct,
    }
    const v = def.computeMonthly(ctx)
    memoLine.set(code, v)
    return v
  }

  function totalMonthlyRevenue(): number {
    return REVENUE_LINE_CODES.reduce((s, c) => s + lineItem(c), 0)
  }

  function totalMonthlyCogs(): number {
    return COGS_LINE_CODES.reduce((s, c) => s + lineItem(c), 0)
  }

  function monthly(code: LineItemCode): number {
    return lineItem(code)
  }

  function annualLineItem(code: LineItemCode): number {
    const def = LINE_ITEMS_BY_CODE[code]
    const m = monthly(code)
    if (
      def.kind === 'computed' &&
      (code === 'ha_gross_margin_pct' || code === 'gross_margin_pct')
    ) {
      return m
    }
    return m * 12
  }

  function lineItemComputeContext(): LineItemComputeContext {
    return {
      assumption,
      rate,
      fixed,
      lineItem,
      totalMonthlyRevenue,
      totalMonthlyCogs,
      totalMonthlySalaries,
      roleMonthlySalary,
      roleCommissionPct,
    }
  }

  function haCogsDisplayRatePct(): number {
    const def = LINE_ITEMS_BY_CODE['ha_cogs']
    if (def.displayRateAs == null) return 0
    return def.displayRateAs(lineItemComputeContext())
  }

  function getTotalRevenue(): number {
    return totalMonthlyRevenue()
  }

  function getTotalCogs(): number {
    return totalMonthlyCogs()
  }

  function getTotalPayroll(): number {
    return (
      roleMonthlySalary('provider') +
      roleMonthlySalary('tech') +
      roleMonthlySalary('office_manager') +
      monthly('payroll_taxes') +
      monthly('health_insurance') +
      monthly('provider_commission') +
      monthly('tech_commission') +
      monthly('office_commission')
    )
  }

  function getTotalMarketing(): number {
    return (
      monthly('digital_marketing') +
      monthly('newspaper_marketing') +
      monthly('seminars_marketing') +
      monthly('google_reviews_marketing')
    )
  }

  function getTotalRent(): number {
    return monthly('rent_cam') + monthly('utilities') + monthly('telephone_internet')
  }

  function getOtherExpenses(): number {
    let sum = 0
    for (const c of OTHER_OPEX_CODES) sum += monthly(c)
    return sum
  }

  return {
    input,
    assumption,
    rate,
    fixed,
    monthly,
    annualLineItem,
    lineItem,
    roleAnnualSalary,
    roleMonthlySalary,
    roleCommissionPct,
    haCogsDisplayRatePct,
    getTotalRevenue,
    getTotalCogs,
    getTotalPayroll,
    getTotalMarketing,
    getTotalRent,
    getOtherExpenses,
    totalMonthlyRevenue,
    totalMonthlyCogs,
    totalMonthlySalaries,
  }
}

export type ValuationEngine = ReturnType<typeof buildEngine>

export type AcquisitionSummaryRow = {
  id: string
  metric: string
  preAcquisition: number | string
  cogsSavings: number | string
  revenueMktgEnh: number | string
  proForma: number | string
}

export function computeAcquisitionSummaryRows(
  e: ValuationEngine,
  pnl: PnlSummaryState,
): AcquisitionSummaryRow[] {
  const annualRevenue = e.getTotalRevenue() * 12
  if (annualRevenue === 0) return []

  const annualCogs = e.getTotalCogs() * 12
  const opexAnnual =
    e.getTotalPayroll() * 12 +
    e.getTotalMarketing() * 12 +
    e.getTotalRent() * 12 +
    e.getOtherExpenses() * 12

  const EBITDA = annualRevenue - annualCogs - opexAnnual
  const improveRevenue = pnl.improvement.revenueDelta || 0
  const pfCogs = pnl.proForma.cogs || 0
  const pfEBITDA = annualRevenue + improveRevenue - pfCogs - opexAnnual

  return [
    {
      id: '1',
      metric: 'Revenue',
      preAcquisition: annualRevenue,
      cogsSavings: '-',
      revenueMktgEnh: improveRevenue,
      proForma: annualRevenue + improveRevenue,
    },
    {
      id: '2',
      metric: 'EBITDA',
      preAcquisition: EBITDA,
      cogsSavings: -1 * (pfCogs - annualCogs),
      revenueMktgEnh: improveRevenue,
      proForma: pfEBITDA,
    },
    {
      id: '3',
      metric: 'Margin',
      preAcquisition: `${round1((EBITDA / annualRevenue) * 100)}%`,
      cogsSavings: '',
      revenueMktgEnh: '',
      proForma: `${round1((pfEBITDA / (annualRevenue + improveRevenue)) * 100)}%`,
    },
  ]
}

export type ValuationMultipleRow = {
  id: string
  purchase: number
  epa: number
  rpa: string
  epf: string
  rpf: string
}

export function computeValuationTableRows(
  epaMultipliers: readonly number[],
  preEbitda: number,
  pfEbitda: number,
  annualRevenue: number,
  improveRevenue: number,
): ValuationMultipleRow[] {
  if (annualRevenue === 0) return []
  return epaMultipliers.map((multiplier, index) => ({
    id: String(index),
    purchase: preEbitda * multiplier,
    epa: multiplier,
    rpa: `${round1((preEbitda * multiplier) / annualRevenue)}x`,
    epf: pfEbitda === 0 ? '0.0x' : `${round1((preEbitda * multiplier) / pfEbitda)}x`,
    rpf:
      annualRevenue + improveRevenue === 0
        ? '0.0x'
        : `${round1((preEbitda * multiplier) / (annualRevenue + improveRevenue))}x`,
  }))
}
