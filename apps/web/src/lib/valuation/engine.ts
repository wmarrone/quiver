import type { LocationSize, Parameter, ParameterOverrides, PnlSummaryDeltas } from '@quiver/types'

export function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10
}

const NO_SCALE_MULTI_IDS = new Set([42, 43, 48])

function findParam(parameters: readonly Parameter[], id: number): Parameter | undefined {
  return parameters.find((p) => p.parameter_id === id)
}

export type ValuationEngineContext = {
  parameters: readonly Parameter[]
  overrides: ParameterOverrides
  locationSize: LocationSize
  locationCount: number
}

export function createValuationEngine(ctx: ValuationEngineContext) {
  const { parameters, overrides, locationSize, locationCount } = ctx

  function getValue(parameterId: number, isPercent = false): number {
    const param = findParam(parameters, parameterId)
    if (!param) return 0
    if (param.type === 'Calculated') {
      return calculateMonthlyValue(parameterId)
    }

    const defaultValue = locationSize === 'small' ? param.small || 0 : param.large || 0
    let baseValue: number
    let isUserEdited = false

    if (param.type === 'Percentage') {
      const customValue = overrides[parameterId]
      if (customValue !== undefined) {
        baseValue = customValue
        isUserEdited = customValue !== defaultValue
      } else {
        baseValue = defaultValue
      }
    } else {
      const monthlyCustomValue = overrides[parameterId]
      if (monthlyCustomValue !== undefined) {
        baseValue = monthlyCustomValue
        isUserEdited = monthlyCustomValue !== defaultValue
      } else {
        baseValue = defaultValue
      }
    }

    if (locationSize === 'multi') {
      if (isPercent) return baseValue
      if (NO_SCALE_MULTI_IDS.has(parameterId)) return baseValue
      return isUserEdited ? baseValue : baseValue * locationCount
    }
    return baseValue
  }

  function getSalaryAnnualValue(parameterId: number): number {
    const param = findParam(parameters, parameterId)
    if (!param) return 0
    const customValue = overrides[parameterId]
    const defaultValue = locationSize === 'small' ? param.small || 0 : param.large || 0
    let baseValue = customValue !== undefined ? customValue : defaultValue
    if (locationSize === 'multi') {
      const isUserEdited = customValue !== undefined && customValue !== defaultValue
      baseValue = isUserEdited ? baseValue : baseValue * locationCount
    }
    return baseValue
  }

  function getSalaryMonthlyValue(parameterId: number): number {
    return getSalaryAnnualValue(parameterId) / 12
  }

  function getTotalRevenue(): number {
    const patient = getValue(40)
    const asp = getValue(42, true)
    const binauralRate = getValue(41, true) / 100
    const HASales = patient * asp * binauralRate * 2
    const batterySales = (HASales * getValue(2, true)) / 100
    const accessories = (HASales * getValue(3, true)) / 100
    const earmolds = (HASales * getValue(4, true)) / 100
    const repairs = (HASales * getValue(5, true)) / 100
    const tpaPatient = getValue(46)
    const dispenseFee = getValue(48, true)
    const brTPA = getValue(47, true) / 100
    const serviceCost = tpaPatient * dispenseFee * brTPA * 2
    return HASales + serviceCost + batterySales + accessories + earmolds + repairs
  }

  function getTotalCogs(): number {
    const patient = getValue(40)
    const asp = getValue(42, true)
    const haCogs = getValue(43, true)
    const binauralRate = getValue(41, true) / 100
    const HASales = patient * asp * binauralRate * 2
    const batterySales = (HASales * getValue(2, true)) / 100
    const accessories = (HASales * getValue(3, true)) / 100
    const earmolds = (HASales * getValue(4, true)) / 100
    const repairs = (HASales * getValue(5, true)) / 100
    const HARevnue = haCogs * patient * binauralRate * 2
    const shipping = (HARevnue * getValue(12, true)) / 100
    return (
      HARevnue +
      (batterySales * getValue(8, true)) / 100 +
      (accessories * getValue(9, true)) / 100 +
      (earmolds * getValue(10, true)) / 100 +
      (repairs * getValue(11, true)) / 100 +
      shipping
    )
  }

  function getTotalPayroll(): number {
    const totalRevenue = getTotalRevenue()
    const providerSalary = getSalaryMonthlyValue(51)
    const techSalary = getSalaryMonthlyValue(53)
    const officeSalary = getSalaryMonthlyValue(55)
    const payrollTaxes = ((providerSalary + techSalary + officeSalary) * getValue(14, true)) / 100
    const insurance = ((providerSalary + techSalary + officeSalary) * getValue(16, true)) / 100
    const providerCommission = (totalRevenue * getValue(52, true)) / 100
    const techCommission = (totalRevenue * getValue(54, true)) / 100
    const officeCommission = (totalRevenue * getValue(56, true)) / 100
    return (
      providerSalary +
      techSalary +
      officeSalary +
      payrollTaxes +
      insurance +
      providerCommission +
      techCommission +
      officeCommission
    )
  }

  function getTotalMarketing(): number {
    return getValue(17) + getValue(18) + getValue(19) + getValue(20)
  }

  function getTotalRent(): number {
    return getValue(21) + getValue(22) + getValue(23)
  }

  function getOtherExpenses(): number {
    let sum = 0
    for (let i = 24; i <= 39; i++) sum += getValue(i)
    return sum
  }

  function calculateMonthlyValue(parameterId: number): number {
    const patient = getValue(40)
    const asp = getValue(42, true)
    const haCogs = getValue(43, true)
    const binauralRate = getValue(41, true) / 100
    const HASales = patient * asp * binauralRate * 2
    const providerSalary = getSalaryMonthlyValue(51)
    const techSalary = getSalaryMonthlyValue(53)
    const officeSalary = getSalaryMonthlyValue(55)
    const tpaPatient = getValue(46)
    const dispenseFee = getValue(48, true)
    const brTPA = getValue(47, true) / 100
    const serviceCost = tpaPatient * dispenseFee * brTPA * 2
    const batterySales = (HASales * getValue(2, true)) / 100
    const accessories = (HASales * getValue(3, true)) / 100
    const earmolds = (HASales * getValue(4, true)) / 100
    const repairs = (HASales * getValue(5, true)) / 100
    const totalRevenue = getTotalRevenue()
    const HARevnue = haCogs * patient * binauralRate * 2
    const shipping = (HARevnue * getValue(12, true)) / 100
    const totalCogs = getTotalCogs()
    const providerCommission = (totalRevenue * getValue(52, true)) / 100
    const techCommission = (totalRevenue * getValue(54, true)) / 100
    const officeCommission = (totalRevenue * getValue(56, true)) / 100
    const grossProfit = totalRevenue - totalCogs

    switch (parameterId) {
      case 1:
        return HASales
      case 2:
      case 3:
      case 4:
      case 5:
        return (HASales * getValue(parameterId, true)) / 100
      case 6:
        return serviceCost
      case 7:
        return HARevnue
      case 8:
        return (batterySales * getValue(parameterId, true)) / 100
      case 9:
        return (accessories * getValue(parameterId, true)) / 100
      case 10:
        return (earmolds * getValue(parameterId, true)) / 100
      case 11:
        return (repairs * getValue(parameterId, true)) / 100
      case 12:
        return shipping
      case 13:
        return providerSalary + officeSalary
      case 14:
      case 16:
        return ((providerSalary + techSalary + officeSalary) * getValue(parameterId, true)) / 100
      case 15:
        return providerCommission + techCommission + officeCommission
      case 41:
      case 47:
        return getValue(parameterId, true)
      case 44:
        return asp === 0 ? 0 : ((asp - haCogs) / asp) * 100
      case 45:
        return totalRevenue === 0 ? 0 : (grossProfit / totalRevenue) * 100
      case 51:
        return providerSalary
      case 52:
        return providerCommission
      case 53:
        return techSalary
      case 54:
        return techCommission
      case 55:
        return officeSalary
      case 56:
        return officeCommission
      default:
        return 0
    }
  }

  function getMonthlyValue(param: Parameter): number {
    if (param.type === 'Amount') {
      const customMonthlyValue = overrides[param.parameter_id]
      if (customMonthlyValue !== undefined) {
        return customMonthlyValue
      }
      const defaultValue = locationSize === 'small' ? param.small || 0 : param.large || 0
      const customValue = overrides[param.parameter_id]
      if (customValue !== undefined) {
        const isUserEdited = customValue !== defaultValue
        if (locationSize === 'multi' && !NO_SCALE_MULTI_IDS.has(param.parameter_id)) {
          return isUserEdited ? customValue : customValue * locationCount
        }
        return customValue
      }
      const baseValue = defaultValue
      return (
        baseValue *
        (locationSize === 'multi' && !NO_SCALE_MULTI_IDS.has(param.parameter_id)
          ? locationCount
          : 1)
      )
    }
    return calculateMonthlyValue(param.parameter_id)
  }

  return {
    getValue,
    getSalaryAnnualValue,
    getSalaryMonthlyValue,
    getTotalRevenue,
    getTotalCogs,
    getTotalPayroll,
    getTotalMarketing,
    getTotalRent,
    getOtherExpenses,
    getMonthlyValue,
    calculateMonthlyValue,
  }
}

export type ValuationEngine = ReturnType<typeof createValuationEngine>

/** Initial P&L Summary deltas when nothing is in localStorage (matches legacy acquisitionSummary defaults). */
export function defaultPnlSummaryDeltas(ctx: ValuationEngineContext): PnlSummaryDeltas {
  const e = createValuationEngine(ctx)
  const annualRev = e.getTotalRevenue() * 12
  if (annualRev <= 0) {
    return { 1: 0, 2: 0, 4: 0, 5: 0, 6: 0, 7: 0, 10: 0, 12: 0 }
  }
  const revenueImprovePercent = e.getValue(49, true)
  const cogsImprovePercent = e.getValue(50, true)
  const improveRev = (annualRev * revenueImprovePercent) / 100
  return {
    1: improveRev,
    2: round2((cogsImprovePercent * (annualRev + improveRev)) / 100),
    4: 0,
    5: 0,
    6: 0,
    7: 0,
    10: revenueImprovePercent,
    12: cogsImprovePercent,
  }
}

export function isPnlSummaryTriggerParameter(param: Parameter): boolean {
  return (
    param.category === 'Revenue' ||
    param.category === 'Cost Of Goods' ||
    param.parameter_id === 49 ||
    param.parameter_id === 50
  )
}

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
  pnl: PnlSummaryDeltas,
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
  const improveRevenue = pnl[1] || 0
  const pfCogs = pnl[2] || 0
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
