import { computeFullModel, type FullModelParams } from './fullModel.js'
import {
  equilibriumReward,
  type EquilibriumParams,
  type EquilibriumRegime,
} from './equilibriumReward.js'
import type { VcpActualsHorizon, VcpCalculatorMetrics, VcpMetricTriple } from './metrics.js'
import { computeTrajectory, type TrajectoryResult } from './trajectory.js'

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

/** Full-model projection: PDF-style closed form with rich steady-state outputs. */
export type VcpFullModelProjectionResult = {
  criticalAvailableNew: number
  regime: EquilibriumRegime
  newPatientsSeen: number
  existingPatientsSeen: number
  monthlyRevenue: number
  annualRevenue: number
  newRevenue: number
  existingRevenue: number
  fractionTimeNew: number
  fractionPatientsNew: number
  fractionRevenueNew: number
  revenuePerHour: number
  revenuePerHourNew: number
  revenuePerHourExisting: number
}

/** Trajectory projection: 12-month path with terminal summary and equilibrium reference. */
export type VcpActiveDatabaseTrend = 'growing' | 'shrinking' | 'stable'

export type VcpTrajectoryProjectionResult = TrajectoryResult & {
  startExistingCount: number
  equilibriumExistingCount: number
  /** End minus start active database over the 12-month path. */
  activeDatabaseChange: number
  activeDatabaseTrend: VcpActiveDatabaseTrend
  terminal: {
    existingCount: number
    newSeen: number
    monthlyRevenue: number
    annualizedRevenue: number
  }
}

const ACTIVE_DATABASE_STABLE_THRESHOLD = 1

export function computeActiveDatabaseTrend(
  startCount: number,
  endCount: number,
): { trend: VcpActiveDatabaseTrend; change: number } {
  const change = endCount - startCount
  if (Math.abs(change) < ACTIVE_DATABASE_STABLE_THRESHOLD) {
    return { trend: 'stable', change }
  }
  return { trend: change > 0 ? 'growing' : 'shrinking', change }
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
 * Maps VCP Calculator metrics to full-model parameters (keeps t_h / t_nh separate).
 */
export function vcpFullModelParamsFromMetrics(
  metrics: VcpCalculatorMetrics,
  source: MetricSource = 'actual',
): FullModelParams | null {
  const availableNew = metricValue(metrics.availableNewPatientCount, source)
  const capacity = metricValue(metrics.hoursAvailable, source)
  const timeNewHelpedMinutes = metricValue(metrics.minutesSpentNewHelped, source)
  const timeNewNotHelpedMinutes = metricValue(metrics.minutesSpentNewNotHelped, source)
  const timeExistingMinutes = metricValue(metrics.minutesSpentExisting, source)
  const closeRatePct = metricValue(metrics.closeRate, source)
  const lossRatePct = metricValue(metrics.activeDatabaseDeclineRate, source)
  const averageTransactionPrice = metricValue(metrics.averageTransactionPrice, source)
  const repurchaseRatePct = metricValue(metrics.repurchaseRate, source)

  if (
    availableNew === null ||
    capacity === null ||
    timeNewHelpedMinutes === null ||
    timeNewNotHelpedMinutes === null ||
    timeExistingMinutes === null ||
    closeRatePct === null ||
    lossRatePct === null ||
    averageTransactionPrice === null ||
    repurchaseRatePct === null
  ) {
    return null
  }

  const conversionRate = closeRatePct / 100
  const lossRate = lossRatePct / 100
  const repurchaseRate = repurchaseRatePct / 100

  if (!isValidRate(conversionRate) || !isValidRate(lossRate) || !isValidRate(repurchaseRate)) {
    return null
  }

  if (
    capacity <= 0 ||
    timeNewHelpedMinutes <= 0 ||
    timeNewNotHelpedMinutes <= 0 ||
    timeExistingMinutes <= 0
  ) {
    return null
  }

  return {
    availableNew,
    capacity,
    timeNewHelped: timeNewHelpedMinutes / 60,
    timeNewNotHelped: timeNewNotHelpedMinutes / 60,
    timeExisting: timeExistingMinutes / 60,
    conversionRate,
    lossRate,
    averageTransactionPrice,
    repurchaseRate,
    applySurvivalToRepurchase: true,
  }
}

/**
 * Computes full-model projection from VCP metrics. Returns null when inputs are
 * incomplete or the model cannot be evaluated safely.
 */
export function computeVcpFullModelProjection(
  metrics: VcpCalculatorMetrics,
  source: MetricSource = 'actual',
): VcpFullModelProjectionResult | null {
  const params = vcpFullModelParamsFromMetrics(metrics, source)
  if (params === null) {
    return null
  }

  try {
    const result = computeFullModel(params)
    return {
      criticalAvailableNew: result.criticalAvailableNew,
      regime: result.regime,
      newPatientsSeen: result.newPatientsSeen,
      existingPatientsSeen: result.existingPatientsSeen,
      monthlyRevenue: result.monthlyRevenue,
      annualRevenue: result.annualRevenue,
      newRevenue: result.newRevenue,
      existingRevenue: result.existingRevenue,
      fractionTimeNew: result.fractionTimeNew,
      fractionPatientsNew: result.fractionPatientsNew,
      fractionRevenueNew: result.fractionRevenueNew,
      revenuePerHour: result.revenuePerHour,
      revenuePerHourNew: result.revenuePerHourNew,
      revenuePerHourExisting: result.revenuePerHourExisting,
    }
  } catch {
    return null
  }
}

/**
 * Trajectory projection from VCP metrics (12 monthly periods).
 */
export function computeVcpTrajectoryProjection(
  metrics: VcpCalculatorMetrics,
  source: MetricSource = 'actual',
): VcpTrajectoryProjectionResult | null {
  const params = vcpFullModelParamsFromMetrics(metrics, source)
  if (params === null) {
    return null
  }

  const startExistingCount = metricValue(metrics.activeDatabaseCount, source) ?? 0

  try {
    const steadyState = computeFullModel(params)
    const trajectory = computeTrajectory({
      ...params,
      existingPopulation: startExistingCount,
      periods: 12,
    })

    const lastPoint = trajectory.points.at(-1)
    if (lastPoint === undefined) {
      return null
    }

    const endExistingCount = lastPoint.existingCount * (1 - params.lossRate) + lastPoint.newSold

    const { trend, change } = computeActiveDatabaseTrend(startExistingCount, endExistingCount)

    return {
      ...trajectory,
      startExistingCount,
      equilibriumExistingCount: steadyState.existingPatientsSeen,
      activeDatabaseChange: change,
      activeDatabaseTrend: trend,
      terminal: {
        existingCount: endExistingCount,
        newSeen: lastPoint.newSeen,
        monthlyRevenue: lastPoint.totalRevenue,
        annualizedRevenue: lastPoint.totalRevenue * 12,
      },
    }
  } catch {
    return null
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
 * Returns metrics with equilibrium best-case revenue applied to revenue actual fields.
 * Preserves user-entered goals and potential values.
 */
export function applyVcpEquilibriumActuals(metrics: VcpCalculatorMetrics): VcpCalculatorMetrics {
  const projection = computeVcpEquilibriumProjection(metrics, 'actual')

  if (projection === null) {
    return {
      ...metrics,
      revenue: { ...metrics.revenue, actual: null },
      revenuePerHour: { ...metrics.revenuePerHour, actual: null },
    }
  }

  return {
    ...metrics,
    revenue: { ...metrics.revenue, actual: projection.annualRevenue },
    revenuePerHour: {
      ...metrics.revenuePerHour,
      actual: projection.revenuePerHour,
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
