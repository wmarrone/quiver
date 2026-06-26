/**
 * 12-month iterative equilibrium trajectory (PDF recursion).
 */

import { computeFullModel, type FullModelParams } from './fullModel.js'
import type { EquilibriumRegime } from './equilibriumReward.js'

export interface TrajectoryParams {
  availableNew: number
  capacity: number
  timeNewHelped: number
  timeNewNotHelped: number
  timeExisting: number
  conversionRate: number
  lossRate: number
  averageTransactionPrice: number
  repurchaseRate: number
  /** Starting existing-patient book size (period 0). */
  existingPopulation: number
  /** Number of monthly periods to simulate (default 12). */
  periods?: number
  applySurvivalToRepurchase?: boolean
}

export interface TrajectoryPoint {
  period: number
  newSeen: number
  newSold: number
  existingCount: number
  newRevenue: number
  existingRevenue: number
  totalRevenue: number
  timeNew: number
  timeExisting: number
}

export interface TrajectoryResult {
  points: TrajectoryPoint[]
  regime: EquilibriumRegime
  criticalAvailableNew: number
}

function toFullModelParams(params: TrajectoryParams): FullModelParams {
  const {
    availableNew,
    capacity,
    timeNewHelped,
    timeNewNotHelped,
    timeExisting,
    conversionRate,
    lossRate,
    averageTransactionPrice,
    repurchaseRate,
    applySurvivalToRepurchase,
  } = params

  return {
    availableNew,
    capacity,
    timeNewHelped,
    timeNewNotHelped,
    timeExisting,
    conversionRate,
    lossRate,
    averageTransactionPrice,
    repurchaseRate,
    applySurvivalToRepurchase,
  }
}

/**
 * Iterates the equilibrium recursion month-by-month.
 *
 * Each period: existing patients consume capacity first; remaining hours (bounded
 * by available new) go to new patients; book updates via N_E(next) = N_E·(1−d) + newSold.
 */
export function computeTrajectory(params: TrajectoryParams): TrajectoryResult {
  const {
    availableNew: nu,
    capacity: kappa,
    timeNewHelped: th,
    timeNewNotHelped: tnh,
    timeExisting: tE,
    conversionRate: h,
    lossRate: d,
    averageTransactionPrice: a,
    repurchaseRate: r,
    existingPopulation,
    periods = 12,
    applySurvivalToRepurchase = true,
  } = params

  if (kappa <= 0 || th <= 0 || tnh <= 0 || tE <= 0) {
    throw new Error('Cannot compute trajectory: capacity and time fields must be positive')
  }

  if (h < 0 || h > 1 || d < 0 || d > 1 || r < 0 || r > 1) {
    throw new Error('Cannot compute trajectory: rates must be between 0 and 1')
  }

  if (d <= 0) {
    throw new Error('Cannot compute trajectory: lossRate must be positive')
  }

  const timePerNew = h * th + (1 - h) * tnh
  if (timePerNew <= 0) {
    throw new Error('Cannot compute trajectory: time per new patient is zero or negative')
  }

  if (periods <= 0 || !Number.isFinite(periods)) {
    throw new Error('Cannot compute trajectory: periods must be a positive integer')
  }

  const steadyState = computeFullModel(toFullModelParams(params))
  const survivalFactor = applySurvivalToRepurchase ? 1 - d : 1

  let existingBook = Math.max(0, existingPopulation)
  const points: TrajectoryPoint[] = []

  for (let period = 1; period <= periods; period++) {
    const existingCount = existingBook
    const timeExisting = existingCount * tE
    const remainingCapacity = Math.max(0, kappa - timeExisting)
    const capacityBoundNew = remainingCapacity / timePerNew
    const newSeen = Math.max(0, Math.min(nu, capacityBoundNew))
    const newSold = newSeen * h
    const timeNew = newSeen * timePerNew
    const newRevenue = newSold * a
    const existingRevenue = existingCount * survivalFactor * r * a
    const totalRevenue = newRevenue + existingRevenue

    points.push({
      period,
      newSeen,
      newSold,
      existingCount,
      newRevenue,
      existingRevenue,
      totalRevenue,
      timeNew,
      timeExisting,
    })

    existingBook = existingCount * (1 - d) + newSold
  }

  return {
    points,
    regime: steadyState.regime,
    criticalAvailableNew: steadyState.criticalAvailableNew,
  }
}
