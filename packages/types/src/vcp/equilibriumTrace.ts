import {
  traceEquilibriumReward,
  type EquilibriumParams,
  type EquilibriumResult,
  type EquilibriumTraceStep,
} from './equilibriumReward.js'
import { VCP_METRIC_DEFINITION_BY_FIELD } from './definitions.js'
import {
  listMissingVcpEquilibriumActualFields,
  VCP_EQUILIBRIUM_REQUIRED_ACTUAL_FIELDS,
} from './plannerFields.js'
import type { VcpEquilibriumProjectionResult } from './projections.js'
import type { VcpCalculatorMetrics, VcpMetricField, VcpMetricTriple } from './metrics.js'

export type VcpEquilibriumTraceStep = EquilibriumTraceStep

export type VcpEquilibriumTraceRawInput = {
  field: VcpMetricField
  label: string
  value: number
}

export type VcpEquilibriumTrace = {
  status: 'ok' | 'missing-inputs' | 'invalid' | 'error'
  missingFields?: readonly VcpMetricField[]
  errorMessage?: string
  rawInputs: VcpEquilibriumTraceRawInput[]
  mappingSteps: VcpEquilibriumTraceStep[]
  engineParams: EquilibriumParams | null
  engineSteps: VcpEquilibriumTraceStep[]
  engineResult: EquilibriumResult | null
  projectionSteps: VcpEquilibriumTraceStep[]
  projection: VcpEquilibriumProjectionResult | null
}

type MetricSource = 'actual' | 'goal'

function fmt(n: number): string {
  if (Number.isInteger(n)) {
    return String(n)
  }
  const rounded = Math.round(n * 1_000_000) / 1_000_000
  return String(rounded)
}

function metricValue(triple: VcpMetricTriple, source: MetricSource): number | null {
  return triple[source]
}

function isValidRate(rate: number): boolean {
  return rate >= 0 && rate <= 1
}

function buildRawInputs(
  metrics: VcpCalculatorMetrics,
  source: MetricSource,
): VcpEquilibriumTraceRawInput[] {
  const rawInputs: VcpEquilibriumTraceRawInput[] = []
  for (const field of VCP_EQUILIBRIUM_REQUIRED_ACTUAL_FIELDS) {
    const value = metricValue(metrics[field], source)
    if (value !== null) {
      rawInputs.push({
        field,
        label: VCP_METRIC_DEFINITION_BY_FIELD[field].label,
        value,
      })
    }
  }
  return rawInputs
}

type MappingTraceResult = {
  params: EquilibriumParams | null
  steps: VcpEquilibriumTraceStep[]
  invalidReason?: string
}

function traceVcpEquilibriumParamsFromMetrics(
  metrics: VcpCalculatorMetrics,
  source: MetricSource,
): MappingTraceResult {
  const steps: VcpEquilibriumTraceStep[] = []
  const helped = metricValue(metrics.minutesSpentNewHelped, source)
  const notHelped = metricValue(metrics.minutesSpentNewNotHelped, source)
  const closeRatePct = metricValue(metrics.closeRate, source)

  let timeNewMin: number | null = null

  if (helped === null && notHelped === null) {
    steps.push({
      label: 'τ_N (minutes)',
      expression: 'TIME NEW HELPED and TIME NEW NOT HELPED are both missing',
      value: null,
    })
  } else if (closeRatePct === null) {
    if (helped !== null && notHelped !== null) {
      timeNewMin = (helped + notHelped) / 2
      steps.push({
        label: 'τ_N (minutes)',
        expression: `Average of helped and not-helped (close rate missing): (${fmt(helped)} + ${fmt(notHelped)}) / 2`,
        value: timeNewMin,
      })
    } else {
      timeNewMin = helped ?? notHelped
      steps.push({
        label: 'τ_N (minutes)',
        expression: 'Single available new-patient time field',
        value: timeNewMin,
      })
    }
  } else {
    const closeFrac = closeRatePct / 100
    const h = helped ?? notHelped ?? 0
    const nh = notHelped ?? helped ?? 0
    timeNewMin = h * closeFrac + nh * (1 - closeFrac)
    steps.push({
      label: 'τ_N (minutes)',
      expression: `Close-rate weighted: ${fmt(h)}·${fmt(closeFrac)} + ${fmt(nh)}·${fmt(1 - closeFrac)}`,
      value: timeNewMin,
    })
  }

  const availableNew = metricValue(metrics.availableNewPatientCount, source)
  const capacity = metricValue(metrics.hoursAvailable, source)
  const timeExistingMinutes = metricValue(metrics.minutesSpentExisting, source)
  const lossRatePct = metricValue(metrics.activeDatabaseDeclineRate, source)
  const rewardNew = metricValue(metrics.averageTransactionPrice, source)
  const repurchaseRatePct = metricValue(metrics.repurchaseRate, source)

  if (
    availableNew === null ||
    capacity === null ||
    timeNewMin === null ||
    timeExistingMinutes === null ||
    closeRatePct === null ||
    lossRatePct === null ||
    rewardNew === null ||
    repurchaseRatePct === null
  ) {
    return { params: null, steps }
  }

  const conversionRate = closeRatePct / 100
  steps.push({
    label: 'ρ_N (conversion rate)',
    expression: `CLOSE / 100 = ${fmt(closeRatePct)} / 100`,
    value: conversionRate,
  })

  const lossRate = lossRatePct / 100
  steps.push({
    label: 'ρ_E (loss rate)',
    expression: `DECLINE / 100 = ${fmt(lossRatePct)} / 100`,
    value: lossRate,
  })

  if (!isValidRate(conversionRate) || !isValidRate(lossRate)) {
    return {
      params: null,
      steps,
      invalidReason: 'Conversion or loss rate is outside 0–100%',
    }
  }

  if (capacity <= 0 || timeNewMin <= 0 || timeExistingMinutes <= 0) {
    return {
      params: null,
      steps,
      invalidReason: 'Capacity or time fields must be positive',
    }
  }

  const timeNewHours = timeNewMin / 60
  steps.push({
    label: 'τ_N (hours)',
    expression: `τ_N minutes / 60 = ${fmt(timeNewMin)} / 60`,
    value: timeNewHours,
  })

  const timeExistingHours = timeExistingMinutes / 60
  steps.push({
    label: 'τ_E (hours)',
    expression: `TIME ON EXISTING minutes / 60 = ${fmt(timeExistingMinutes)} / 60`,
    value: timeExistingHours,
  })

  const rewardExisting = (repurchaseRatePct / 100) * rewardNew
  steps.push({
    label: 'r_E (reward existing)',
    expression: `(REPURCHASE / 100) × ATP = (${fmt(repurchaseRatePct)} / 100) × ${fmt(rewardNew)}`,
    value: rewardExisting,
  })

  const params: EquilibriumParams = {
    availableNew,
    capacity,
    timeNew: timeNewHours,
    timeExisting: timeExistingHours,
    conversionRate,
    lossRate,
    rewardNew,
    rewardExisting,
  }

  steps.push({
    label: 'Engine params assembled',
    expression: 'ν, κ, τ_N, τ_E, ρ_N, ρ_E, r_N, r_E',
    value: null,
  })

  return { params, steps }
}

function buildProjectionSteps(
  engineResult: EquilibriumResult,
  hoursAvailable: number | null,
): { steps: VcpEquilibriumTraceStep[]; projection: VcpEquilibriumProjectionResult } {
  const steps: VcpEquilibriumTraceStep[] = []
  const annualRevenue = engineResult.reward * 12

  steps.push({
    label: 'Annual revenue',
    expression: `monthlyReward × 12 = ${fmt(engineResult.reward)} × 12`,
    value: annualRevenue,
  })

  const revenuePerHour =
    hoursAvailable === null || hoursAvailable <= 0 ? null : annualRevenue / (hoursAvailable * 12)

  if (hoursAvailable === null || hoursAvailable <= 0) {
    steps.push({
      label: 'Revenue / hour',
      expression: 'Cannot compute: hours available missing or non-positive',
      value: null,
    })
  } else {
    steps.push({
      label: 'Revenue / hour',
      expression: `annualRevenue / (hoursAvailable × 12) = ${fmt(annualRevenue)} / (${fmt(hoursAvailable)} × 12)`,
      value: revenuePerHour,
    })
  }

  return {
    steps,
    projection: {
      monthlyReward: engineResult.reward,
      annualRevenue,
      revenuePerHour,
      criticalAvailableNew: engineResult.criticalAvailableNew,
      regime: engineResult.regime,
    },
  }
}

export function computeVcpEquilibriumTrace(
  metrics: VcpCalculatorMetrics,
  source: MetricSource = 'actual',
): VcpEquilibriumTrace {
  const rawInputs = buildRawInputs(metrics, source)
  const missingFields = listMissingVcpEquilibriumActualFields(metrics)
  const mapping = traceVcpEquilibriumParamsFromMetrics(metrics, source)

  if (missingFields.length > 0) {
    return {
      status: 'missing-inputs',
      missingFields,
      rawInputs,
      mappingSteps: mapping.steps,
      engineParams: null,
      engineSteps: [],
      engineResult: null,
      projectionSteps: [],
      projection: null,
    }
  }

  if (mapping.params === null) {
    return {
      status: 'invalid',
      errorMessage: mapping.invalidReason ?? 'Inputs could not be mapped to engine parameters',
      rawInputs,
      mappingSteps: mapping.steps,
      engineParams: null,
      engineSteps: [],
      engineResult: null,
      projectionSteps: [],
      projection: null,
    }
  }

  try {
    const engineTrace = traceEquilibriumReward(mapping.params)
    const hoursAvailable = metricValue(metrics.hoursAvailable, source)
    const { steps: projectionSteps, projection } = buildProjectionSteps(
      engineTrace.result,
      hoursAvailable,
    )

    return {
      status: 'ok',
      rawInputs,
      mappingSteps: mapping.steps,
      engineParams: mapping.params,
      engineSteps: engineTrace.steps,
      engineResult: engineTrace.result,
      projectionSteps,
      projection,
    }
  } catch (error) {
    return {
      status: 'error',
      errorMessage: error instanceof Error ? error.message : 'Unknown equilibrium error',
      rawInputs,
      mappingSteps: mapping.steps,
      engineParams: mapping.params,
      engineSteps: [],
      engineResult: null,
      projectionSteps: [],
      projection: null,
    }
  }
}
