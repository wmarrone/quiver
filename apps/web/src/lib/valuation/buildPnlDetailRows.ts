import type { AssumptionCode } from '@quiver/types'
import { ASSUMPTION_META } from '@quiver/types'
import type { LineItemCode, ValuationLineCategory } from '@quiver/types'
import { LINE_ITEMS, LINE_ITEMS_BY_CODE, type LineItemDef } from '@quiver/types'
import { PROFILE_LARGE, PROFILE_SMALL } from '@quiver/types'
import { ROLE_CODES, ROLE_META } from '@quiver/types'
import type { RoleCode } from '@quiver/types'
import type { ValuationEngine } from './engine'

export type PnlDetailRowLevel =
  | 'category'
  | 'sub_category'
  | 'assumption'
  | 'line_item'
  | 'role_salary'
  | 'role_commission'
  | 'total'

export type PnlDetailRow = {
  id: string
  level: PnlDetailRowLevel
  displayName: string
  categoryLabel: string
  subCategory: string
  assumptionCode?: AssumptionCode
  lineCode?: LineItemCode
  role?: RoleCode
  roleField?: 'salary' | 'commission'
  monthly?: number | string
  annual?: number | string
  small?: number
  large?: number
}

/** Legacy sequence for the Assumptions section (includes computed margin line items). */
const ASSUMPTION_SECTION_SEQUENCE: readonly (AssumptionCode | LineItemCode)[] = [
  'patients_per_month',
  'binaural_rate_pct',
  'ha_asp',
  'ha_cogs_per_unit',
  'ha_gross_margin_pct',
  'gross_margin_pct',
  'tpa_patients_per_month',
  'tpa_binaural_rate_pct',
  'tpa_dispense_fee',
]

type CategoryGroupKind = 'revenue' | 'cogs' | 'operating_expenses'

type CategoryGroup = {
  kind: CategoryGroupKind
  label: string
  categories: readonly ValuationLineCategory[]
}

const CATEGORY_ORDER: readonly CategoryGroup[] = [
  { kind: 'revenue', label: 'Revenue', categories: ['revenue'] },
  { kind: 'cogs', label: 'Cost Of Goods', categories: ['cogs'] },
  {
    kind: 'operating_expenses',
    label: 'Operating Expenses',
    categories: ['payroll', 'marketing', 'occupancy', 'other_opex'],
  },
]

type SubtotalConfig = {
  label: string
  idPrefix: string
  getMonthly: (engine: ValuationEngine) => number
}

/** Per-leaf-category subtotal emitted inside `operating_expenses` after each subCategory block. */
const OPERATING_EXPENSE_SUBTOTALS: Partial<Record<ValuationLineCategory, SubtotalConfig>> = {
  payroll: {
    label: '    Payroll Total',
    idPrefix: 'payroll_total',
    getMonthly: (e) => e.getTotalPayroll(),
  },
  marketing: {
    label: '    Marketing Total',
    idPrefix: 'mkt_total',
    getMonthly: (e) => e.getTotalMarketing(),
  },
  occupancy: {
    label: '    Rent Total',
    idPrefix: 'rent_total',
    getMonthly: (e) => e.getTotalRent(),
  },
  other_opex: {
    label: '    Other Expenses Total',
    idPrefix: 'other_total',
    getMonthly: (e) => e.getOtherExpenses(),
  },
}

function groupBy<T>(items: T[], key: (t: T) => string): Record<string, T[]> {
  const out: Record<string, T[]> = {}
  for (const item of items) {
    const k = key(item)
    if (out[k] == null) out[k] = []
    out[k]!.push(item)
  }
  return out
}

function isAssumptionCode(x: AssumptionCode | LineItemCode): x is AssumptionCode {
  return x in ASSUMPTION_META
}

function assumptionDefaults(code: AssumptionCode): { small: number; large: number } {
  return {
    small: PROFILE_SMALL.assumptions[code],
    large: PROFILE_LARGE.assumptions[code],
  }
}

function lineItemDefaults(def: LineItemDef): { small?: number; large?: number } {
  if (def.defaultPerSize == null) return {}
  return { small: def.defaultPerSize.small, large: def.defaultPerSize.large }
}

function pushLineItemHead(
  result: PnlDetailRow[],
  categoryLabel: string,
  def: LineItemDef,
  engine: ValuationEngine,
): void {
  const monthlyTotal = engine.monthly(def.code)
  const annualTotal = engine.annualLineItem(def.code)
  const d = lineItemDefaults(def)
  result.push({
    id: `head_${categoryLabel}_${def.subCategory}_${def.code}`,
    level: 'line_item',
    displayName: `    ${def.label}`,
    categoryLabel,
    subCategory: def.subCategory,
    lineCode: def.code,
    small: d.small,
    large: d.large,
    monthly: Math.round(monthlyTotal),
    annual: Math.round(annualTotal),
  })
}

function pushSubCategory(
  result: PnlDetailRow[],
  group: CategoryGroup,
  subItems: LineItemDef[],
  engine: ValuationEngine,
): void {
  const subCategory = subItems[0]!.subCategory
  if (group.label !== subCategory) {
    result.push({
      id: `subcat_${group.kind}_${subCategory}`,
      level: 'sub_category',
      displayName: `  ${subCategory}`,
      categoryLabel: group.label,
      subCategory,
    })
  }

  for (const def of subItems) {
    pushLineItemHead(result, group.label, def, engine)
  }

  if (group.kind === 'operating_expenses') {
    const leafCat = subItems[0]!.category
    const cfg = OPERATING_EXPENSE_SUBTOTALS[leafCat]
    if (cfg != null) {
      const m = cfg.getMonthly(engine)
      result.push({
        id: `${cfg.idPrefix}_${subCategory}`,
        level: 'total',
        displayName: cfg.label,
        categoryLabel: group.label,
        subCategory,
        monthly: Math.round(m),
        annual: Math.round(m * 12),
      })
    }
  }
}

function pushGroupTotals(
  result: PnlDetailRow[],
  group: CategoryGroup,
  engine: ValuationEngine,
): void {
  const totalRevenue = engine.getTotalRevenue()
  const totalCogs = engine.getTotalCogs()

  if (group.kind === 'revenue') {
    result.push({
      id: `total_${group.kind}`,
      level: 'total',
      displayName: `  Revenue Total`,
      categoryLabel: group.label,
      subCategory: '',
      monthly: Math.round(totalRevenue),
      annual: Math.round(totalRevenue * 12),
    })
    return
  }

  if (group.kind === 'cogs') {
    result.push({
      id: `total_${group.kind}`,
      level: 'total',
      displayName: `  Cost of Goods Total`,
      categoryLabel: group.label,
      subCategory: '',
      monthly: Math.round(totalCogs),
      annual: Math.round(totalCogs * 12),
    })
    const grossProfit = totalRevenue - totalCogs
    result.push({
      id: `gross_profit_${group.kind}`,
      level: 'total',
      displayName: `  Gross Profit`,
      categoryLabel: group.label,
      subCategory: '',
      monthly: Math.round(grossProfit),
      annual: Math.round(grossProfit * 12),
    })
    return
  }

  const totalOperatingExpenses =
    engine.getTotalPayroll() +
    engine.getTotalMarketing() +
    engine.getTotalRent() +
    engine.getOtherExpenses()
  const EBITDA = totalRevenue - totalCogs - totalOperatingExpenses
  const marginPercentage = totalRevenue > 0 ? (EBITDA / totalRevenue) * 100 : 0
  result.push({
    id: `total_${group.kind}`,
    level: 'total',
    displayName: `  Operating Expenses Total`,
    categoryLabel: group.label,
    subCategory: '',
    monthly: Math.round(totalOperatingExpenses),
    annual: Math.round(totalOperatingExpenses * 12),
  })
  result.push({
    id: 'total_ebitda_',
    level: 'total',
    displayName: `  EBITDA`,
    categoryLabel: group.label,
    subCategory: '',
    monthly: Math.round(EBITDA),
    annual: Math.round(EBITDA * 12),
  })
  result.push({
    id: 'total_margin_',
    level: 'total',
    displayName: `  Margin`,
    categoryLabel: group.label,
    subCategory: '',
    monthly: Math.round(marginPercentage * 100) / 100,
    annual: Math.round(marginPercentage * 100) / 100,
  })
}

export function buildPnlDetailRows(engine: ValuationEngine): PnlDetailRow[] {
  const result: PnlDetailRow[] = []

  for (const group of CATEGORY_ORDER) {
    const items = LINE_ITEMS.filter((li) => group.categories.includes(li.category)).sort(
      (a, b) => a.sequence - b.sequence,
    )
    if (items.length === 0) continue

    result.push({
      id: `cat_${group.kind}`,
      level: 'category',
      displayName: group.label,
      categoryLabel: group.label,
      subCategory: '',
    })

    const bySub = groupBy(items, (p) => p.subCategory)
    const subKeys = Object.keys(bySub).sort((a, b) => {
      const amin = Math.min(...bySub[a]!.map((p) => p.sequence))
      const bmin = Math.min(...bySub[b]!.map((p) => p.sequence))
      return amin - bmin
    })

    for (const subCategory of subKeys) {
      pushSubCategory(result, group, bySub[subCategory]!, engine)
    }

    pushGroupTotals(result, group, engine)
  }

  // Assumptions section
  const assumptionsCategory = 'Assumptions'
  result.push({
    id: `cat_${assumptionsCategory}`,
    level: 'category',
    displayName: assumptionsCategory,
    categoryLabel: assumptionsCategory,
    subCategory: '',
  })

  for (const entry of ASSUMPTION_SECTION_SEQUENCE) {
    if (isAssumptionCode(entry)) {
      const code = entry
      const meta = ASSUMPTION_META[code]
      const { small, large } = assumptionDefaults(code)
      const monthlyVal = engine.assumption(code)
      const annualVal = meta.unit === 'count' ? monthlyVal * 12 : monthlyVal
      result.push({
        id: `asm_${code}`,
        level: 'assumption',
        displayName: `    ${meta.label}`,
        categoryLabel: assumptionsCategory,
        subCategory: 'Assumptions',
        assumptionCode: code,
        small,
        large,
        monthly: Math.round(monthlyVal),
        annual: Math.round(annualVal),
      })
    } else {
      const def = LINE_ITEMS_BY_CODE[entry]
      pushLineItemHead(result, assumptionsCategory, def, engine)
    }
  }

  // Compensation
  const compLabel = 'Compensation'
  result.push({
    id: `cat_${compLabel}`,
    level: 'category',
    displayName: compLabel,
    categoryLabel: compLabel,
    subCategory: '',
  })

  for (const role of ROLE_CODES) {
    const meta = ROLE_META[role]
    result.push({
      id: `subcat_${compLabel}_${role}`,
      level: 'sub_category',
      displayName: `  ${meta.subCategoryLabel}`,
      categoryLabel: compLabel,
      subCategory: meta.subCategoryLabel,
    })

    const salMonthly = engine.roleMonthlySalary(role)
    const salAnnual = engine.roleAnnualSalary(role)
    const commissionLineCode: LineItemCode =
      role === 'provider'
        ? 'provider_commission'
        : role === 'tech'
          ? 'tech_commission'
          : 'office_commission'
    const commDef = LINE_ITEMS_BY_CODE[commissionLineCode]
    const commMonthly = engine.monthly(commissionLineCode)
    const commAnnual = commMonthly * 12
    const commDefaults = lineItemDefaults(commDef)

    result.push({
      id: `role_sal_${role}`,
      level: 'role_salary',
      displayName: `    ${meta.salaryLabel}`,
      categoryLabel: compLabel,
      subCategory: meta.subCategoryLabel,
      role,
      roleField: 'salary',
      small: PROFILE_SMALL.roles[role].annualSalary,
      large: PROFILE_LARGE.roles[role].annualSalary,
      monthly: Math.round(salMonthly),
      annual: Math.round(salAnnual),
    })
    result.push({
      id: `role_com_${role}`,
      level: 'role_commission',
      displayName: `    ${meta.commissionLabel}`,
      categoryLabel: compLabel,
      subCategory: meta.subCategoryLabel,
      role,
      roleField: 'commission',
      lineCode: commissionLineCode,
      small: commDefaults.small,
      large: commDefaults.large,
      monthly: Math.round(commMonthly),
      annual: Math.round(commAnnual),
    })
  }

  return result
}

export function multiBenchmarkValue(row: PnlDetailRow, locationCount: number): number | null {
  if (row.level === 'assumption' && row.assumptionCode != null) {
    const meta = ASSUMPTION_META[row.assumptionCode]
    const large = PROFILE_LARGE.assumptions[row.assumptionCode]
    if (meta.unit === 'percent') return large
    if (!meta.scalesWithLocations) return large
    return large * locationCount
  }
  if (row.level === 'line_item' && row.lineCode != null) {
    const def = LINE_ITEMS_BY_CODE[row.lineCode]
    if (def.kind === 'percentage') return def.defaultPerSize?.large ?? 0
    if (!def.scalesWithLocations) return def.defaultPerSize?.large ?? 0
    return (def.defaultPerSize?.large ?? 0) * locationCount
  }
  if (row.level === 'role_salary' && row.role != null) {
    return PROFILE_LARGE.roles[row.role].annualSalary * locationCount
  }
  if (row.level === 'role_commission' && row.role != null) {
    const code =
      row.role === 'provider'
        ? 'provider_commission'
        : row.role === 'tech'
          ? 'tech_commission'
          : 'office_commission'
    return LINE_ITEMS_BY_CODE[code].defaultPerSize?.large ?? 0
  }
  if (row.small !== undefined && row.large !== undefined && row.lineCode != null) {
    const def = LINE_ITEMS_BY_CODE[row.lineCode]
    if (def.scalesWithLocations) return row.large * locationCount
    return row.large
  }
  return null
}
