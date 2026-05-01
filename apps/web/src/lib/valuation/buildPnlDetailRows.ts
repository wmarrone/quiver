import type { Parameter } from '@quiver/types'
import type { ValuationEngine } from './engine'

export type PnlDetailRowLevel = 'category' | 'sub_category' | 'head' | 'total'

export type PnlDetailRow = {
  id: string
  level: PnlDetailRowLevel
  displayName: string
  category: string
  sub_category: string
  head: string
  parameter_id: number | ''
  type?: string
  small?: number
  large?: number
  monthly?: number | string
  annual?: number | string
  /** Head rows only — used for `getMonthlyValue`. */
  param?: Parameter
}

const CATEGORY_ORDER = [
  'Revenue',
  'Cost Of Goods',
  'Operating Expenses',
  'Assumptions',
  'Compensation',
] as const

function groupBy<T>(items: T[], key: (t: T) => string): Record<string, T[]> {
  const out: Record<string, T[]> = {}
  for (const item of items) {
    const k = key(item)
    if (out[k] == null) out[k] = []
    out[k]!.push(item)
  }
  return out
}

export function buildPnlDetailRows(
  catalog: readonly Parameter[],
  engine: ValuationEngine,
): PnlDetailRow[] {
  const result: PnlDetailRow[] = []
  const filtered = catalog.filter((p) => p.parameter_id !== 49 && p.parameter_id !== 50)
  const sorted = [...filtered].sort((a, b) => a.sequence - b.sequence)
  const totalRevenue = engine.getTotalRevenue()
  const totalCogs = engine.getTotalCogs()
  const totalPayroll = engine.getTotalPayroll()
  const totalMarketing = engine.getTotalMarketing()
  const totalRent = engine.getTotalRent()
  const totalOtherExpenses = engine.getOtherExpenses()

  const groupedByCategory = groupBy(sorted, (p) => p.category)

  for (const category of CATEGORY_ORDER) {
    const catParams = groupedByCategory[category]
    if (catParams == null || catParams.length === 0) continue

    result.push({
      id: `cat_${category}`,
      level: 'category',
      displayName: category,
      category,
      sub_category: '',
      head: '',
      parameter_id: '',
    })

    const bySub = groupBy(catParams, (p) => p.sub_category)
    const subKeys = Object.keys(bySub).sort((a, b) => {
      const amin = Math.min(...bySub[a]!.map((p) => p.sequence))
      const bmin = Math.min(...bySub[b]!.map((p) => p.sequence))
      return amin - bmin
    })
    for (const subCategory of subKeys) {
      const subParams = bySub[subCategory]!
      if (category !== subCategory) {
        result.push({
          id: `subcat_${category}_${subCategory}`,
          level: 'sub_category',
          displayName: `  ${subCategory}`,
          category,
          sub_category: subCategory,
          head: '',
          parameter_id: '',
        })
      }

      const byHead = groupBy(subParams, (p) => p.head)
      const headKeys = Object.keys(byHead).sort((a, b) => {
        const amin = Math.min(...byHead[a]!.map((p) => p.sequence))
        const bmin = Math.min(...byHead[b]!.map((p) => p.sequence))
        return amin - bmin
      })
      for (const head of headKeys) {
        const headParam = byHead[head]![0]!
        let monthlyTotal: number
        let annualTotal: number
        if ([51, 53, 55].includes(headParam.parameter_id)) {
          annualTotal = engine.getSalaryAnnualValue(headParam.parameter_id)
          monthlyTotal = engine.getSalaryMonthlyValue(headParam.parameter_id)
        } else {
          monthlyTotal = engine.getMonthlyValue(headParam)
          annualTotal = [42, 43, 48].includes(headParam.parameter_id)
            ? monthlyTotal
            : monthlyTotal * 12
        }
        result.push({
          id: `head_${category}_${subCategory}_${head}`,
          level: 'head',
          displayName: `    ${head}`,
          category,
          sub_category: subCategory,
          head,
          parameter_id: headParam.parameter_id,
          type: headParam.type,
          small: headParam.small,
          large: headParam.large,
          monthly: Math.round(monthlyTotal),
          annual: Math.round(annualTotal),
          param: headParam,
        })
      }

      const sl = subCategory.toLowerCase()
      if (sl.includes('provider')) {
        const providerSalary = engine.getSalaryMonthlyValue(51)
        const providerCommission = (totalRevenue * engine.getValue(52, true)) / 100
        const providerTotal = providerSalary + providerCommission
        result.push({
          id: `provider_total_${category}_${subCategory}`,
          level: 'total',
          displayName: `    Provider Total`,
          category,
          sub_category: subCategory,
          head: '',
          parameter_id: '',
          monthly: Math.round(providerTotal),
          annual: Math.round(providerTotal * 12),
        })
      }
      if (sl.includes('tech')) {
        const techSalary = engine.getSalaryMonthlyValue(53)
        const techCommission = (totalRevenue * engine.getValue(54, true)) / 100
        const techTotal = techSalary + techCommission
        result.push({
          id: `tech_total_${category}_${subCategory}`,
          level: 'total',
          displayName: `    Tech Total`,
          category,
          sub_category: subCategory,
          head: '',
          parameter_id: '',
          monthly: Math.round(techTotal),
          annual: Math.round(techTotal * 12),
        })
      }
      if (sl.includes('office manager')) {
        const officeSalary = engine.getSalaryMonthlyValue(55)
        const officeCommission = (totalRevenue * engine.getValue(56, true)) / 100
        const officeTotal = officeSalary + officeCommission
        result.push({
          id: `office_total_${category}_${subCategory}`,
          level: 'total',
          displayName: `    Office Manager Total`,
          category,
          sub_category: subCategory,
          head: '',
          parameter_id: '',
          monthly: Math.round(officeTotal),
          annual: Math.round(officeTotal * 12),
        })
      }
      if (sl.includes('marketing') || sl.includes('advertising')) {
        result.push({
          id: `mkt_total_${category}_${subCategory}`,
          level: 'total',
          displayName: `    Marketing Total`,
          category,
          sub_category: subCategory,
          head: '',
          parameter_id: '',
          monthly: Math.round(totalMarketing),
          annual: Math.round(totalMarketing * 12),
        })
      }
      if (sl.includes('rent') || sl.includes('facility') || sl.includes('utilities')) {
        result.push({
          id: `rent_total_${category}_${subCategory}`,
          level: 'total',
          displayName: `    Rent Total`,
          category,
          sub_category: subCategory,
          head: '',
          parameter_id: '',
          monthly: Math.round(totalRent),
          annual: Math.round(totalRent * 12),
        })
      }
      if (sl.includes('other') && sl.includes('expense')) {
        result.push({
          id: `other_total_${category}_${subCategory}`,
          level: 'total',
          displayName: `    Other Expenses Total`,
          category,
          sub_category: subCategory,
          head: '',
          parameter_id: '',
          monthly: Math.round(totalOtherExpenses),
          annual: Math.round(totalOtherExpenses * 12),
        })
      }
      if (sl.includes('payroll')) {
        result.push({
          id: `payroll_total_${category}_${subCategory}`,
          level: 'total',
          displayName: `    Payroll Total`,
          category,
          sub_category: subCategory,
          head: '',
          parameter_id: '',
          monthly: Math.round(totalPayroll),
          annual: Math.round(totalPayroll * 12),
        })
      }
    }

    const cl = category.toLowerCase()
    if (cl.includes('revenue')) {
      result.push({
        id: `total_${category}`,
        level: 'total',
        displayName: `  Revenue Total`,
        category,
        sub_category: '',
        head: '',
        parameter_id: '',
        monthly: Math.round(totalRevenue),
        annual: Math.round(totalRevenue * 12),
      })
    }
    if (cl.includes('cost') || cl.includes('cogs')) {
      result.push({
        id: `total_${category}`,
        level: 'total',
        displayName: `  Cost of Goods Total`,
        category,
        sub_category: '',
        head: '',
        parameter_id: '',
        monthly: Math.round(totalCogs),
        annual: Math.round(totalCogs * 12),
      })
      const grossProfit = totalRevenue - totalCogs
      result.push({
        id: `gross_profit_${category}`,
        level: 'total',
        displayName: `  Gross Profit`,
        category,
        sub_category: '',
        head: '',
        parameter_id: '',
        monthly: Math.round(grossProfit),
        annual: Math.round(grossProfit * 12),
      })
    }
    if (cl.includes('operating expenses')) {
      const totalOperatingExpenses = totalPayroll + totalMarketing + totalRent + totalOtherExpenses
      const EBITDA =
        totalRevenue - totalCogs - (totalPayroll + totalMarketing + totalRent + totalOtherExpenses)
      const marginPercentage = totalRevenue > 0 ? (EBITDA / totalRevenue) * 100 : 0
      result.push({
        id: `total_${category}`,
        level: 'total',
        displayName: `  Operating Expenses Total`,
        category,
        sub_category: '',
        head: '',
        parameter_id: '',
        monthly: Math.round(totalOperatingExpenses),
        annual: Math.round(totalOperatingExpenses * 12),
      })
      result.push({
        id: 'total_ebitda_',
        level: 'total',
        displayName: `  EBITDA`,
        category,
        sub_category: '',
        head: '',
        parameter_id: '',
        monthly: Math.round(EBITDA),
        annual: Math.round(EBITDA * 12),
      })
      result.push({
        id: 'total_margin_',
        level: 'total',
        displayName: `  Margin`,
        category,
        sub_category: '',
        head: '',
        parameter_id: '',
        monthly: Math.round(marginPercentage * 100) / 100,
        annual: Math.round(marginPercentage * 100) / 100,
      })
    }
  }

  return result
}

export function multiBenchmarkValue(row: PnlDetailRow, locationCount: number): number | null {
  if (row.level !== 'head' || typeof row.large !== 'number' || row.parameter_id === '') return null
  const id = row.parameter_id as number
  if (row.type === 'Percentage') return row.large
  if ([42, 43, 48].includes(id)) return row.large
  return row.large * locationCount
}
