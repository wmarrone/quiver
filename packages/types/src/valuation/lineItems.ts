import type { AssumptionCode } from './assumptions.js'
import type { RoleCode } from './roles.js'

export type ValuationLineCategory =
  | 'revenue'
  | 'cogs'
  | 'payroll'
  | 'marketing'
  | 'occupancy'
  | 'other_opex'
  | 'assumptions'
  | 'compensation'

export type LineItemKind = 'percentage' | 'fixed_amount' | 'computed'

export type LineItemCode =
  | 'ha_sales'
  | 'battery_sales'
  | 'accessory_sales'
  | 'earmold_sales'
  | 'repair_sales'
  | 'tpa_service'
  | 'ha_cogs'
  | 'battery_cogs'
  | 'accessory_cogs'
  | 'earmold_cogs'
  | 'repair_cogs'
  | 'shipping_cogs'
  | 'wages_display'
  | 'payroll_taxes'
  | 'commissions_total'
  | 'health_insurance'
  | 'digital_marketing'
  | 'newspaper_marketing'
  | 'seminars_marketing'
  | 'google_reviews_marketing'
  | 'rent_cam'
  | 'utilities'
  | 'telephone_internet'
  | 'accounting'
  | 'legal'
  | 'bad_debt'
  | 'bank_fee'
  | 'charities_contributions'
  | 'computer_web_services'
  | 'credit_card_fees'
  | 'dues_subscription'
  | 'entertainment_meals'
  | 'insurance_liability'
  | 'insurance_workers_comp'
  | 'travel_lodging'
  | 'office_expense'
  | 'postage_shipping'
  | 'repairs_maintenance'
  | 'taxes_licenses'
  | 'ha_gross_margin_pct'
  | 'gross_margin_pct'
  | 'provider_commission'
  | 'tech_commission'
  | 'office_commission'

export type LineItemComputeContext = {
  assumption: (code: AssumptionCode) => number
  rate: (code: LineItemCode) => number
  fixed: (code: LineItemCode) => number
  lineItem: (code: LineItemCode) => number
  totalMonthlyRevenue: () => number
  totalMonthlyCogs: () => number
  totalMonthlySalaries: () => number
  roleMonthlySalary: (role: RoleCode) => number
  roleCommissionPct: (role: RoleCode) => number
}

export type LineItemDef = {
  code: LineItemCode
  category: ValuationLineCategory
  subCategory: string
  label: string
  kind: LineItemKind
  scalesWithLocations: boolean
  defaultPerSize?: { small: number; large: number }
  sequence: number
  computeMonthly: (ctx: LineItemComputeContext) => number
  displayRateAs?: (ctx: LineItemComputeContext) => number
}

function haSales(ctx: LineItemComputeContext): number {
  return (
    ctx.assumption('patients_per_month') *
    ctx.assumption('ha_asp') *
    (ctx.assumption('binaural_rate_pct') / 100) *
    2
  )
}

function haCogsDollars(ctx: LineItemComputeContext): number {
  return (
    ctx.assumption('ha_cogs_per_unit') *
    ctx.assumption('patients_per_month') *
    (ctx.assumption('binaural_rate_pct') / 100) *
    2
  )
}

export const LINE_ITEMS: readonly LineItemDef[] = [
  {
    code: 'ha_sales',
    category: 'revenue',
    subCategory: 'HA Sale',
    label: 'Hearing Aids',
    kind: 'computed',
    scalesWithLocations: true,
    sequence: 11010,
    computeMonthly: (ctx) => haSales(ctx),
  },
  {
    code: 'battery_sales',
    category: 'revenue',
    subCategory: 'Other Sale',
    label: 'Batteries',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 12010,
    defaultPerSize: { small: 1.5, large: 1.5 },
    computeMonthly: (ctx) => (haSales(ctx) * ctx.rate('battery_sales')) / 100,
  },
  {
    code: 'accessory_sales',
    category: 'revenue',
    subCategory: 'Other Sale',
    label: 'Accessories',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 12020,
    defaultPerSize: { small: 1, large: 1 },
    computeMonthly: (ctx) => (haSales(ctx) * ctx.rate('accessory_sales')) / 100,
  },
  {
    code: 'earmold_sales',
    category: 'revenue',
    subCategory: 'Other Sale',
    label: 'Earmolds',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 12030,
    defaultPerSize: { small: 0.8, large: 0.8 },
    computeMonthly: (ctx) => (haSales(ctx) * ctx.rate('earmold_sales')) / 100,
  },
  {
    code: 'repair_sales',
    category: 'revenue',
    subCategory: 'Other Sale',
    label: 'Repair & Replacement',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 12040,
    defaultPerSize: { small: 2, large: 2 },
    computeMonthly: (ctx) => (haSales(ctx) * ctx.rate('repair_sales')) / 100,
  },
  {
    code: 'tpa_service',
    category: 'revenue',
    subCategory: 'Other Sale',
    label: 'Service',
    kind: 'computed',
    scalesWithLocations: true,
    sequence: 12050,
    computeMonthly: (ctx) =>
      ctx.assumption('tpa_patients_per_month') *
      ctx.assumption('tpa_dispense_fee') *
      (ctx.assumption('tpa_binaural_rate_pct') / 100) *
      2,
  },
  {
    code: 'ha_cogs',
    category: 'cogs',
    subCategory: 'HA COGS',
    label: 'Hearing Aids',
    kind: 'computed',
    scalesWithLocations: true,
    sequence: 21010,
    /** Legacy Parameters page: show implied HA COGS % of ASP as `100 - HA gross margin %`. */
    displayRateAs: (ctx) => 100 - ctx.lineItem('ha_gross_margin_pct'),
    computeMonthly: (ctx) => haCogsDollars(ctx),
  },
  {
    code: 'battery_cogs',
    category: 'cogs',
    subCategory: 'Other COGS',
    label: 'Batteries',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 22010,
    defaultPerSize: { small: 33, large: 33 },
    computeMonthly: (ctx) => (ctx.lineItem('battery_sales') * ctx.rate('battery_cogs')) / 100,
  },
  {
    code: 'accessory_cogs',
    category: 'cogs',
    subCategory: 'Other COGS',
    label: 'Accessories',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 22020,
    defaultPerSize: { small: 33, large: 33 },
    computeMonthly: (ctx) => (ctx.lineItem('accessory_sales') * ctx.rate('accessory_cogs')) / 100,
  },
  {
    code: 'earmold_cogs',
    category: 'cogs',
    subCategory: 'Other COGS',
    label: 'Earmolds',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 22030,
    defaultPerSize: { small: 33, large: 33 },
    computeMonthly: (ctx) => (ctx.lineItem('earmold_sales') * ctx.rate('earmold_cogs')) / 100,
  },
  {
    code: 'repair_cogs',
    category: 'cogs',
    subCategory: 'Other COGS',
    label: 'Repair & Replacement',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 22040,
    defaultPerSize: { small: 33, large: 33 },
    computeMonthly: (ctx) => (ctx.lineItem('repair_sales') * ctx.rate('repair_cogs')) / 100,
  },
  {
    code: 'shipping_cogs',
    category: 'cogs',
    subCategory: 'Other COGS',
    label: 'Shipping & Handling',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 22050,
    defaultPerSize: { small: 1, large: 1 },
    computeMonthly: (ctx) => (haCogsDollars(ctx) * ctx.rate('shipping_cogs')) / 100,
  },
  {
    code: 'wages_display',
    category: 'payroll',
    subCategory: 'Payroll',
    label: 'Wages',
    kind: 'computed',
    scalesWithLocations: true,
    sequence: 31010,
    computeMonthly: (ctx) =>
      ctx.roleMonthlySalary('provider') + ctx.roleMonthlySalary('office_manager'),
  },
  {
    code: 'payroll_taxes',
    category: 'payroll',
    subCategory: 'Payroll',
    label: 'Payroll Taxes',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 31020,
    defaultPerSize: { small: 10, large: 10 },
    computeMonthly: (ctx) => (ctx.totalMonthlySalaries() * ctx.rate('payroll_taxes')) / 100,
  },
  {
    code: 'commissions_total',
    category: 'payroll',
    subCategory: 'Payroll',
    label: 'Commissions',
    kind: 'computed',
    scalesWithLocations: true,
    sequence: 31030,
    computeMonthly: (ctx) =>
      ctx.lineItem('provider_commission') +
      ctx.lineItem('tech_commission') +
      ctx.lineItem('office_commission'),
  },
  {
    code: 'health_insurance',
    category: 'payroll',
    subCategory: 'Payroll',
    label: 'Insurance, Health',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 31040,
    defaultPerSize: { small: 11, large: 11 },
    computeMonthly: (ctx) => (ctx.totalMonthlySalaries() * ctx.rate('health_insurance')) / 100,
  },
  {
    code: 'digital_marketing',
    category: 'marketing',
    subCategory: 'Marketing',
    label: 'Digital',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 32010,
    defaultPerSize: { small: 4000, large: 4000 },
    computeMonthly: (ctx) => ctx.fixed('digital_marketing'),
  },
  {
    code: 'newspaper_marketing',
    category: 'marketing',
    subCategory: 'Marketing',
    label: 'Newspaper',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 32020,
    defaultPerSize: { small: 0, large: 500 },
    computeMonthly: (ctx) => ctx.fixed('newspaper_marketing'),
  },
  {
    code: 'seminars_marketing',
    category: 'marketing',
    subCategory: 'Marketing',
    label: 'Seminars',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 32030,
    defaultPerSize: { small: 0, large: 1500 },
    computeMonthly: (ctx) => ctx.fixed('seminars_marketing'),
  },
  {
    code: 'google_reviews_marketing',
    category: 'marketing',
    subCategory: 'Marketing',
    label: 'Google Reviews',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 32040,
    defaultPerSize: { small: 0, large: 500 },
    computeMonthly: (ctx) => ctx.fixed('google_reviews_marketing'),
  },
  {
    code: 'rent_cam',
    category: 'occupancy',
    subCategory: 'Rent',
    label: 'Rent & CAM',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 33010,
    defaultPerSize: { small: 2800, large: 2800 },
    computeMonthly: (ctx) => ctx.fixed('rent_cam'),
  },
  {
    code: 'utilities',
    category: 'occupancy',
    subCategory: 'Rent',
    label: 'Utilities',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 33020,
    defaultPerSize: { small: 1500, large: 1500 },
    computeMonthly: (ctx) => ctx.fixed('utilities'),
  },
  {
    code: 'telephone_internet',
    category: 'occupancy',
    subCategory: 'Rent',
    label: 'Telephone and Internet',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 33030,
    defaultPerSize: { small: 1500, large: 1500 },
    computeMonthly: (ctx) => ctx.fixed('telephone_internet'),
  },
  {
    code: 'accounting',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Accounting',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34010,
    defaultPerSize: { small: 400, large: 1000 },
    computeMonthly: (ctx) => ctx.fixed('accounting'),
  },
  {
    code: 'legal',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Legal',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34020,
    defaultPerSize: { small: 0, large: 1000 },
    computeMonthly: (ctx) => ctx.fixed('legal'),
  },
  {
    code: 'bad_debt',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Bad Debt Expense',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34030,
    defaultPerSize: { small: 400, large: 400 },
    computeMonthly: (ctx) => ctx.fixed('bad_debt'),
  },
  {
    code: 'bank_fee',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Bank Fee',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34040,
    defaultPerSize: { small: 100, large: 100 },
    computeMonthly: (ctx) => ctx.fixed('bank_fee'),
  },
  {
    code: 'charities_contributions',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Charities & Contributions',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34050,
    defaultPerSize: { small: 100, large: 100 },
    computeMonthly: (ctx) => ctx.fixed('charities_contributions'),
  },
  {
    code: 'computer_web_services',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Computer & Web Services',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34060,
    defaultPerSize: { small: 200, large: 200 },
    computeMonthly: (ctx) => ctx.fixed('computer_web_services'),
  },
  {
    code: 'credit_card_fees',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Credit Card Fees',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34070,
    defaultPerSize: { small: 100, large: 100 },
    computeMonthly: (ctx) => ctx.fixed('credit_card_fees'),
  },
  {
    code: 'dues_subscription',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Dues & Subscription',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34080,
    defaultPerSize: { small: 100, large: 100 },
    computeMonthly: (ctx) => ctx.fixed('dues_subscription'),
  },
  {
    code: 'entertainment_meals',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Entertainment and Meals',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34090,
    defaultPerSize: { small: 100, large: 100 },
    computeMonthly: (ctx) => ctx.fixed('entertainment_meals'),
  },
  {
    code: 'insurance_liability',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Insurance, Liability',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34100,
    defaultPerSize: { small: 250, large: 250 },
    computeMonthly: (ctx) => ctx.fixed('insurance_liability'),
  },
  {
    code: 'insurance_workers_comp',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Insurance, Workers Comp.',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34110,
    defaultPerSize: { small: 150, large: 150 },
    computeMonthly: (ctx) => ctx.fixed('insurance_workers_comp'),
  },
  {
    code: 'travel_lodging',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Travel & Lodging',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34120,
    defaultPerSize: { small: 200, large: 200 },
    computeMonthly: (ctx) => ctx.fixed('travel_lodging'),
  },
  {
    code: 'office_expense',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Office Expense',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34130,
    defaultPerSize: { small: 200, large: 200 },
    computeMonthly: (ctx) => ctx.fixed('office_expense'),
  },
  {
    code: 'postage_shipping',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Postage & Shipping',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34140,
    defaultPerSize: { small: 100, large: 100 },
    computeMonthly: (ctx) => ctx.fixed('postage_shipping'),
  },
  {
    code: 'repairs_maintenance',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Repair & Maintenance',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34150,
    defaultPerSize: { small: 1500, large: 1500 },
    computeMonthly: (ctx) => ctx.fixed('repairs_maintenance'),
  },
  {
    code: 'taxes_licenses',
    category: 'other_opex',
    subCategory: 'Other Expense',
    label: 'Taxes & Licenses',
    kind: 'fixed_amount',
    scalesWithLocations: true,
    sequence: 34160,
    defaultPerSize: { small: 300, large: 300 },
    computeMonthly: (ctx) => ctx.fixed('taxes_licenses'),
  },
  {
    code: 'ha_gross_margin_pct',
    category: 'assumptions',
    subCategory: 'Assumptions',
    label: 'Hearing Aid gross margin',
    kind: 'computed',
    scalesWithLocations: false,
    sequence: 41050,
    computeMonthly: (ctx) => {
      const asp = ctx.assumption('ha_asp')
      const unit = ctx.assumption('ha_cogs_per_unit')
      if (asp === 0) return 0
      return ((asp - unit) / asp) * 100
    },
  },
  {
    code: 'gross_margin_pct',
    category: 'assumptions',
    subCategory: 'Assumptions',
    label: 'Gross margin',
    kind: 'computed',
    scalesWithLocations: false,
    sequence: 41060,
    computeMonthly: (ctx) => {
      const tr = ctx.totalMonthlyRevenue()
      const tc = ctx.totalMonthlyCogs()
      if (tr === 0) return 0
      return ((tr - tc) / tr) * 100
    },
  },
  {
    code: 'provider_commission',
    category: 'compensation',
    subCategory: 'Provider',
    label: 'Commission',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 51020,
    defaultPerSize: { small: 6, large: 6 },
    computeMonthly: (ctx) => (ctx.totalMonthlyRevenue() * ctx.roleCommissionPct('provider')) / 100,
  },
  {
    code: 'tech_commission',
    category: 'compensation',
    subCategory: 'Tech',
    label: 'Commissions',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 52020,
    defaultPerSize: { small: 0, large: 2 },
    computeMonthly: (ctx) => (ctx.totalMonthlyRevenue() * ctx.roleCommissionPct('tech')) / 100,
  },
  {
    code: 'office_commission',
    category: 'compensation',
    subCategory: 'Office Manager',
    label: 'Commissions',
    kind: 'percentage',
    scalesWithLocations: true,
    sequence: 53020,
    defaultPerSize: { small: 1, large: 1 },
    computeMonthly: (ctx) =>
      (ctx.totalMonthlyRevenue() * ctx.roleCommissionPct('office_manager')) / 100,
  },
]

export const LINE_ITEMS_BY_CODE: Record<LineItemCode, LineItemDef> = Object.fromEntries(
  LINE_ITEMS.map((d) => [d.code, d]),
) as Record<LineItemCode, LineItemDef>

export const OTHER_OPEX_CODES: readonly LineItemCode[] = [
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
]

export const REVENUE_LINE_CODES: readonly LineItemCode[] = [
  'ha_sales',
  'tpa_service',
  'battery_sales',
  'accessory_sales',
  'earmold_sales',
  'repair_sales',
] as const

export const COGS_LINE_CODES: readonly LineItemCode[] = [
  'ha_cogs',
  'battery_cogs',
  'accessory_cogs',
  'earmold_cogs',
  'repair_cogs',
  'shipping_cogs',
] as const

export function isPnlSummaryTriggerLineItem(def: LineItemDef): boolean {
  return def.category === 'revenue' || def.category === 'cogs'
}

export function isPnlSummaryTriggerAssumption(code: AssumptionCode): boolean {
  return code === 'revenue_improvement_pct' || code === 'cogs_improvement_pct'
}
