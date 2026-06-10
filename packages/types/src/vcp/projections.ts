import {
  equilibriumReward,
  type EquilibriumParams,
  type EquilibriumRegime,
} from './equilibriumReward.js'
import type { VcpActualsHorizon, VcpCalculatorMetrics, VcpMetricTriple } from './metrics.js'

export type VcpEquilibriumProjectionResult = {
  monthlyReward: number
  annualRevenue: number
  revenuePerHour: number | null
  criticalAvailableNew: number
  regime: EquilibriumRegime
}

/** Planner projection: window-scaled revenue for the selected T3/T12 horizon. */
export type VcpPlannerEquilibriumProjectionResult = VcpEquilibriumProjectionResult & {
  windowRevenue: number
  windowMonths: 3 | 12
}

type MetricSource = 'actual' | 'goal'

function metricValue(triple: VcpMetricTriple, source: MetricSource): number | null {
  return triple[source]
}

/**
 * Expected minutes per new patient encounter, weighted by close rate when available.
 */
function timeNewMinutes(metrics: VcpCalculatorMetrics, source: MetricSource): number | null {
  const helped = metricValue(metrics.minutesSpentNewHelped, source)
  const notHelped = metricValue(metrics.minutesSpentNewNotHelped, source)
  const closeRate = metricValue(metrics.closeRate, source)

  if (helped === null && notHelped === null) {
    return null
  }

  if (closeRate === null) {
    if (helped !== null && notHelped !== null) {
      return (helped + notHelped) / 2
    }
    return helped ?? notHelped
  }

  const closeFrac = closeRate / 100
  const h = helped ?? notHelped ?? 0
  const nh = notHelped ?? helped ?? 0
  return h * closeFrac + nh * (1 - closeFrac)
}

function isValidRate(rate: number): boolean {
  return rate >= 0 && rate <= 1
}

/**
 * Maps VCP Calculator metrics to equilibrium model parameters.
 *
 * Assumes Calculator inputs are monthly:
 * - hoursAvailable = hours per month
 * - decline and repurchase rates are monthly percentages (0–100)
 * - time fields are minutes per visit
 */
export function vcpEquilibriumParamsFromMetrics(
  metrics: VcpCalculatorMetrics,
  source: MetricSource = 'actual',
): EquilibriumParams | null {
  const availableNew = metricValue(metrics.availableNewPatientCount, source)
  const capacity = metricValue(metrics.hoursAvailable, source)
  const timeExistingMinutes = metricValue(metrics.minutesSpentExisting, source)
  const closeRatePct = metricValue(metrics.closeRate, source)
  const lossRatePct = metricValue(metrics.activeDatabaseDeclineRate, source)
  const rewardNew = metricValue(metrics.averageTransactionPrice, source)
  const repurchaseRatePct = metricValue(metrics.repurchaseRate, source)

  const timeNewMin = timeNewMinutes(metrics, source)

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
    return null
  }

  const conversionRate = closeRatePct / 100
  const lossRate = lossRatePct / 100

  if (!isValidRate(conversionRate) || !isValidRate(lossRate)) {
    return null
  }

  if (capacity <= 0 || timeNewMin <= 0 || timeExistingMinutes <= 0) {
    return null
  }

  return {
    availableNew,
    capacity,
    timeNew: timeNewMin / 60,
    timeExisting: timeExistingMinutes / 60,
    conversionRate,
    lossRate,
    rewardNew,
    rewardExisting: (repurchaseRatePct / 100) * rewardNew,
  }
}

/**
 * Computes equilibrium projection from VCP metrics. Returns null when inputs are
 * incomplete or the model cannot be evaluated safely.
 */
export function computeVcpEquilibriumProjection(
  metrics: VcpCalculatorMetrics,
  source: MetricSource = 'actual',
): VcpEquilibriumProjectionResult | null {
  const params = vcpEquilibriumParamsFromMetrics(metrics, source)
  if (params === null) {
    return null
  }

  try {
    const result = equilibriumReward(params)
    const hoursAvailable = metricValue(metrics.hoursAvailable, source)
    const annualRevenue = result.reward * 12
    const revenuePerHour =
      hoursAvailable === null || hoursAvailable <= 0 ? null : annualRevenue / (hoursAvailable * 12)

    return {
      monthlyReward: result.reward,
      annualRevenue,
      revenuePerHour,
      criticalAvailableNew: result.criticalAvailableNew,
      regime: result.regime,
    }
  } catch {
    return null
  }
}

/**
 * Returns metrics with equilibrium projections applied to revenue fields only.
 * Preserves user-entered actual and goal values.
 */
export function applyVcpEquilibriumProjections(
  metrics: VcpCalculatorMetrics,
): VcpCalculatorMetrics {
  const projection = computeVcpEquilibriumProjection(metrics, 'actual')

  if (projection === null) {
    return {
      ...metrics,
      revenue: { ...metrics.revenue, projected: null },
      revenuePerHour: { ...metrics.revenuePerHour, projected: null },
    }
  }

  return {
    ...metrics,
    revenue: { ...metrics.revenue, projected: projection.annualRevenue },
    revenuePerHour: {
      ...metrics.revenuePerHour,
      projected: projection.revenuePerHour,
    },
  }
}

export function plannerWindowMonths(horizon: VcpActualsHorizon): 3 | 12 {
  return horizon === 'T3' ? 3 : 12
}

/**
 * Clone metrics for equilibrium evaluation. Planner window-sum fields are
 * converted to monthly rates for the steady-state model.
 */
export function metricsForPlannerEquilibrium(
  metrics: VcpCalculatorMetrics,
  horizon: VcpActualsHorizon,
): VcpCalculatorMetrics {
  const months = plannerWindowMonths(horizon)
  let next = { ...metrics }

  const hours = metrics.hoursAvailable.actual
  if (hours !== null) {
    next = {
      ...next,
      hoursAvailable: {
        ...next.hoursAvailable,
        actual: hours / months,
      },
    }
  }

  const availableNew = metrics.availableNewPatientCount.actual
  if (availableNew !== null) {
    next = {
      ...next,
      availableNewPatientCount: {
        ...next.availableNewPatientCount,
        actual: availableNew / months,
      },
    }
  }

  return next
}

export function computeVcpPlannerEquilibriumProjection(
  metrics: VcpCalculatorMetrics,
  horizon: VcpActualsHorizon,
): VcpPlannerEquilibriumProjectionResult | null {
  const windowMonths = plannerWindowMonths(horizon)
  const hoursWindowSum = metrics.hoursAvailable.actual
  const base = computeVcpEquilibriumProjection(
    metricsForPlannerEquilibrium(metrics, horizon),
    'actual',
  )

  if (base === null) {
    return null
  }

  const windowRevenue = base.monthlyReward * windowMonths
  const revenuePerHour =
    hoursWindowSum === null || hoursWindowSum <= 0 ? null : windowRevenue / hoursWindowSum

  return {
    ...base,
    windowRevenue,
    windowMonths,
    revenuePerHour,
  }
}

/**
 * Applies equilibrium projections using planner window normalization. Displayed
 * actuals (window sums) are unchanged on the returned metrics.
 */
export function applyVcpPlannerEquilibriumProjections(
  metrics: VcpCalculatorMetrics,
  horizon: VcpActualsHorizon,
): VcpCalculatorMetrics {
  const projection = computeVcpPlannerEquilibriumProjection(metrics, horizon)

  if (projection === null) {
    return {
      ...metrics,
      revenue: { ...metrics.revenue, projected: null },
      revenuePerHour: { ...metrics.revenuePerHour, projected: null },
    }
  }

  return {
    ...metrics,
    revenue: { ...metrics.revenue, projected: projection.windowRevenue },
    revenuePerHour: {
      ...metrics.revenuePerHour,
      projected: projection.revenuePerHour,
    },
  }
}
