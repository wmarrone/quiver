/**
 * Full equilibrium model (PDF-style closed form) with separate new-patient time
 * split and optional (1 − d) survival on existing-patient repurchase revenue.
 */

import type { EquilibriumRegime } from './equilibriumReward.js'

export interface FullModelParams {
  /** ν — available new customers per period */
  availableNew: number
  /** κ — time capacity per period (hours) */
  capacity: number
  /** t_h — hours per new customer sold to ("helped") */
  timeNewHelped: number
  /** t_nh — hours per new customer not sold to */
  timeNewNotHelped: number
  /** t_E — hours per existing customer per period */
  timeExisting: number
  /** h — conversion / close rate (0–1) */
  conversionRate: number
  /** d — existing customer loss / decline rate (0–1) */
  lossRate: number
  /** a — average transaction price */
  averageTransactionPrice: number
  /** r — existing customer repurchase rate (0–1) */
  repurchaseRate: number
  /** When true, existing revenue uses N_E · (1 − d) · r · a (default). */
  applySurvivalToRepurchase?: boolean
}

export interface FullModelResult {
  /** Ñ_N — critical available new threshold */
  criticalAvailableNew: number
  /** N_N — equilibrium new patients seen */
  newPatientsSeen: number
  /** N_E — equilibrium existing patients seen */
  existingPatientsSeen: number
  /** Monthly revenue from new conversions */
  newRevenue: number
  /** Monthly revenue from existing repurchases */
  existingRevenue: number
  /** Monthly total revenue */
  monthlyRevenue: number
  /** Annual revenue (monthly × 12) */
  annualRevenue: number
  /** Hours spent on new patients per period */
  timeOnNew: number
  /** Hours spent on existing patients per period */
  timeOnExisting: number
  /** Fraction of provider time on new patients (0–1) */
  fractionTimeNew: number
  /** Fraction of patients seen that are new (0–1) */
  fractionPatientsNew: number
  /** Fraction of revenue from new patients (0–1) */
  fractionRevenueNew: number
  /** Overall revenue per capacity hour */
  revenuePerHour: number
  /** New-patient revenue per hour on new patients */
  revenuePerHourNew: number
  /** Existing-patient revenue per hour on existing patients */
  revenuePerHourExisting: number
  regime: EquilibriumRegime
}

function capacityBoundNewPatients(params: FullModelParams): number {
  const {
    capacity,
    conversionRate: h,
    timeNewHelped: th,
    timeNewNotHelped: tnh,
    timeExisting: tE,
    lossRate: d,
  } = params

  if (h <= 0 || d <= 0) {
    throw new Error('Cannot compute full model: conversionRate and lossRate must be positive')
  }

  const denominator = h * th + (1 - h) * tnh + (h / d) * tE
  if (denominator <= 0) {
    throw new Error('Cannot compute full model: capacity denominator is zero or negative')
  }

  return capacity / denominator
}

/**
 * Computes the full-model steady-state equilibrium from PDF-style parameters.
 */
export function computeFullModel(params: FullModelParams): FullModelResult {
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
    applySurvivalToRepurchase = true,
  } = params

  if (kappa <= 0 || th <= 0 || tnh <= 0 || tE <= 0) {
    throw new Error('Cannot compute full model: capacity and time fields must be positive')
  }

  if (h < 0 || h > 1 || d < 0 || d > 1 || r < 0 || r > 1) {
    throw new Error('Cannot compute full model: rates must be between 0 and 1')
  }

  const criticalAvailableNew = capacityBoundNewPatients(params)
  const regime: EquilibriumRegime =
    nu >= criticalAvailableNew ? 'at-or-above-critical' : 'below-critical'
  const newPatientsSeen = Math.min(nu, criticalAvailableNew)

  if (d === 0) {
    throw new Error('Cannot compute full model: lossRate is zero')
  }

  const existingPatientsSeen = (newPatientsSeen * h) / d
  const newRevenue = newPatientsSeen * h * a
  const survivalFactor = applySurvivalToRepurchase ? 1 - d : 1
  const existingRevenue = existingPatientsSeen * survivalFactor * r * a
  const monthlyRevenue = newRevenue + existingRevenue

  const timeOnNew = newPatientsSeen * (h * th + (1 - h) * tnh)
  const timeOnExisting = existingPatientsSeen * tE
  const totalTime = timeOnNew + timeOnExisting

  const fractionTimeNew = totalTime > 0 ? timeOnNew / totalTime : 0
  const totalPatients = newPatientsSeen + existingPatientsSeen
  const fractionPatientsNew = totalPatients > 0 ? newPatientsSeen / totalPatients : 0
  const fractionRevenueNew = monthlyRevenue > 0 ? newRevenue / monthlyRevenue : 0

  const revenuePerHour = monthlyRevenue / kappa
  const revenuePerHourNew = timeOnNew > 0 ? newRevenue / timeOnNew : 0
  const revenuePerHourExisting = timeOnExisting > 0 ? existingRevenue / timeOnExisting : 0

  return {
    criticalAvailableNew,
    newPatientsSeen,
    existingPatientsSeen,
    newRevenue,
    existingRevenue,
    monthlyRevenue,
    annualRevenue: monthlyRevenue * 12,
    timeOnNew,
    timeOnExisting,
    fractionTimeNew,
    fractionPatientsNew,
    fractionRevenueNew,
    revenuePerHour,
    revenuePerHourNew,
    revenuePerHourExisting,
    regime,
  }
}
