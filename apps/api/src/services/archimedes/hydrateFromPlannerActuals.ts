import type {
  ArchimedesHydrationCalibration,
  ArchimedesInputs,
  ArchimedesPulledKey,
  VcpPlannerActualsResponse,
} from '@quiver/types'

function monthsForHorizon(horizon: VcpPlannerActualsResponse['horizon']): number {
  return horizon === 'T3' ? 3 : 12
}

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x))

export type ArchimedesHydrationResult = {
  inputs: ArchimedesInputs
  /** Lever keys (plus usedHours) populated from non-null org actuals for this window. */
  pulledKeys: ArchimedesPulledKey[]
  calibration: ArchimedesHydrationCalibration
}

/** 100 × repurchases ÷ Σ monthly active database. Null when the sum is 0 or a count is missing. */
export function repurchaseRateMonthlyPercent(actuals: VcpPlannerActualsResponse): number | null {
  const series = actuals.activeDatabaseMonthlySeries
  if (series == null || actuals.repurchasedCountActual == null) return null
  const active = series.reduce((total, point) => total + point.count, 0)
  if (active <= 0) return null
  return (100 * actuals.repurchasedCountActual) / active
}

/**
 * Existing patients seen, annualized (× 12 ÷ months), ÷ active database.
 * Unclamped. Null when either input is missing or the active database is not positive.
 */
export function existingSeenRateCountPath(
  actuals: VcpPlannerActualsResponse,
  months: number,
): number | null {
  if (
    actuals.existingPatientsSeenActual == null ||
    actuals.activeDatabaseCountActual == null ||
    actuals.activeDatabaseCountActual <= 0 ||
    !(months > 0)
  ) {
    return null
  }
  const annualizedSeen = actuals.existingPatientsSeenActual * (12 / months)
  return annualizedSeen / actuals.activeDatabaseCountActual
}

function countBasedExistingSeenRate(
  actuals: VcpPlannerActualsResponse,
  months: number,
): number | null {
  const rate = existingSeenRateCountPath(actuals, months)
  return rate == null ? null : clamp(rate, 0, 24)
}

/** Unrounded Σ fell out ÷ Σ prior active. Null when the prior sum is 0. */
export function pooledDeclineRatio(
  series: VcpPlannerActualsResponse['activeDatabaseDeclineMonthlySeries'],
): number | null {
  if (series == null || series.length === 0) return null
  const fellOut = series.reduce((total, point) => total + point.fellOutCount, 0)
  const prior = series.reduce((total, point) => total + point.priorActiveCount, 0)
  if (prior <= 0) return null
  return fellOut / prior
}

/**
 * Keys whose demo default would change the residual.
 * `tpaTimeHelped` is always a number on `ArchimedesInputs` (the demo is 120).
 * The simulator uses that number whenever it is non-null, so an unpulled value
 * is not a fallback to `timeNewHelped`. The residual requires the key itself.
 */
export function residualRequiredKeys(
  inputs: ArchimedesInputs,
  _pulled: ReadonlySet<ArchimedesPulledKey>,
): ArchimedesPulledKey[] {
  const keys: ArchimedesPulledKey[] = ['usedHours', 'activeDatabase', 'timeOnExisting']
  if (inputs.availNew > 0) {
    keys.push('availNew', 'closeRate', 'timeNewHelped', 'timeNewNotHelped')
  }
  if (inputs.tpaEnabled && inputs.tpaNew > 0) {
    keys.push('tpaNew', 'tpaCloseRate', 'tpaTimeHelped', 'timeNewNotHelped')
  }
  if (inputs.repurchaseRate > 0) {
    keys.push('repurchaseRate', 'timeNewHelped')
    if (inputs.tpaEnabled) keys.push('tpaTimeHelped')
  }
  if (inputs.availableHours > 0) keys.push('availableHours')
  return [...new Set(keys)]
}

/**
 * Solve existingSeenRate so measured used hours = modelled new + repurchase +
 * existing load. Mirrors month-1 load in simulateArchimedes.
 */
function residualExistingSeenRate(
  inputs: ArchimedesInputs,
  measuredUsedHoursPerMonth: number,
  pulled: ReadonlySet<ArchimedesPulledKey>,
): { rate: number; measuredUsedMinutes: number; modeledNonExistingMinutes: number } | null {
  if (!residualRequiredKeys(inputs, pulled).every((key) => pulled.has(key))) return null
  if (
    !(measuredUsedHoursPerMonth > 0) ||
    !(inputs.activeDatabase > 0) ||
    !(inputs.timeOnExisting > 0)
  ) {
    return null
  }

  const close = clamp(inputs.closeRate / 100, 0, 1)
  const tpaClose = clamp((inputs.tpaCloseRate || 0) / 100, 0, 1)
  const tHelpedPriv = inputs.timeNewHelped
  // Same choice as monthConstants in simulate.ts. The field is non-null on
  // ArchimedesInputs, so this is the stored number, including the demo 120.
  const tHelpedTpa = inputs.tpaTimeHelped != null ? inputs.tpaTimeHelped : inputs.timeNewHelped
  const tNot = inputs.timeNewNotHelped
  const blendPriv = close * tHelpedPriv + (1 - close) * tNot
  const blendTpa = tpaClose * tHelpedTpa + (1 - tpaClose) * tNot

  const oppTpaIn = inputs.tpaEnabled === false ? 0 : inputs.tpaNew || 0
  const totalNewIn = (inputs.availNew || 0) + oppTpaIn
  const tpaShare = totalNewIn > 0 ? oppTpaIn / totalNewIn : 0

  const newMin = (inputs.availNew || 0) * blendPriv + oppTpaIn * blendTpa
  const repWant = inputs.activeDatabase * clamp(inputs.repurchaseRate / 100, 0, 1)
  const repMin = repWant * (1 - tpaShare) * tHelpedPriv + repWant * tpaShare * tHelpedTpa

  // A month whose new and repurchase load already exceeds capacity has no
  // linear residual. Clamping the leftover to 0 would publish a rate the
  // simulator will not reproduce.
  const minutesAvail = inputs.availableHours * 60
  if (minutesAvail > 0 && newMin + repMin > minutesAvail + 1e-6) {
    return null
  }

  const measuredUsedMinutes = measuredUsedHoursPerMonth * 60
  const denom = inputs.activeDatabase * (inputs.timeOnExisting / 12)
  if (!(denom > 0)) return null

  const residual = measuredUsedMinutes - newMin - repMin
  const rate = clamp(residual / denom, 0, 24)
  return {
    rate,
    measuredUsedMinutes,
    modeledNonExistingMinutes: newMin + repMin,
  }
}

/**
 * Map org planner actuals onto Archimedes monthly-rate inputs.
 * Non-null actuals win; otherwise keep `defaults` (typically DEFAULT_INPUTS).
 */
export function hydrateArchimedesFromPlannerActuals(
  actuals: VcpPlannerActualsResponse,
  defaults: ArchimedesInputs,
  monthsOverride?: number,
): ArchimedesHydrationResult {
  const months = monthsOverride ?? monthsForHorizon(actuals.horizon)
  const out: ArchimedesInputs = { ...defaults }
  const pulledKeys: ArchimedesPulledKey[] = []

  if (actuals.newPatientPrivateCountActual != null) {
    out.availNew = actuals.newPatientPrivateCountActual / months
    pulledKeys.push('availNew')
  }
  if (actuals.newPatientTpaCountActual != null) {
    out.tpaNew = actuals.newPatientTpaCountActual / months
    pulledKeys.push('tpaNew')
  }

  if (actuals.hoursAvailableActual != null) {
    out.availableHours = actuals.hoursAvailableActual / months
    pulledKeys.push('availableHours')
  }

  if (actuals.usedProviderHoursActual != null) {
    out.usedHours = actuals.usedProviderHoursActual / months
    pulledKeys.push('usedHours')
  }

  if (actuals.closeRateActual != null) {
    out.closeRate = actuals.closeRateActual
    pulledKeys.push('closeRate')
  }

  if (actuals.privateAverageTransactionPriceActual != null) {
    out.atp = actuals.privateAverageTransactionPriceActual
    pulledKeys.push('atp')
  }

  if (actuals.activeDatabaseCountActual != null) {
    out.activeDatabase = actuals.activeDatabaseCountActual
    pulledKeys.push('activeDatabase')
  }

  const declineRatio = pooledDeclineRatio(actuals.activeDatabaseDeclineMonthlySeries)
  if (declineRatio != null) {
    out.declineRate = 100 * (1 - (1 - declineRatio) ** 12)
    out.declineIsAnnual = true
    pulledKeys.push('declineRate')
  }

  const repurchaseRate = repurchaseRateMonthlyPercent(actuals)
  if (repurchaseRate != null) {
    out.repurchaseRate = repurchaseRate
    pulledKeys.push('repurchaseRate')
  }

  if (actuals.minutesSpentNewHelpedActual != null) {
    out.timeNewHelped = actuals.minutesSpentNewHelpedActual
    pulledKeys.push('timeNewHelped')
  }

  if (actuals.minutesSpentNewNotHelpedActual != null) {
    out.timeNewNotHelped = actuals.minutesSpentNewNotHelpedActual
    pulledKeys.push('timeNewNotHelped')
  }

  if (actuals.minutesSpentExistingActual != null) {
    out.timeOnExisting = actuals.minutesSpentExistingActual
    pulledKeys.push('timeOnExisting')
  }

  const tpaOn = (actuals.newPatientTpaCountActual ?? 0) > 0 || (actuals.tpaUnitCountActual ?? 0) > 0
  if (tpaOn) {
    out.tpaEnabled = true
    if (actuals.tpaCloseRateActual != null) {
      out.tpaCloseRate = actuals.tpaCloseRateActual
      pulledKeys.push('tpaCloseRate')
    }
    if (actuals.tpaFitFeeActual != null) {
      out.tpaFitFee = actuals.tpaFitFeeActual
      pulledKeys.push('tpaFitFee')
    }
    if (actuals.tpaAddlRevenueActual != null) {
      out.tpaAddlRevenue = actuals.tpaAddlRevenueActual
      pulledKeys.push('tpaAddlRevenue')
    }
    if (actuals.minutesSpentTpaHelpedActual != null) {
      out.tpaTimeHelped = actuals.minutesSpentTpaHelpedActual
      pulledKeys.push('tpaTimeHelped')
    }
  } else {
    out.tpaEnabled = false
  }

  const pulled = new Set(pulledKeys)
  const countRate = countBasedExistingSeenRate(actuals, months)
  const measuredUsedHoursPerMonth =
    actuals.usedProviderHoursActual != null ? actuals.usedProviderHoursActual / months : null
  const residual =
    measuredUsedHoursPerMonth != null
      ? residualExistingSeenRate(out, measuredUsedHoursPerMonth, pulled)
      : null

  let calibration: ArchimedesHydrationCalibration
  if (residual != null) {
    out.existingSeenRate = residual.rate
    calibration = {
      method: 'residual',
      existingSeenRate: residual.rate,
      measuredUsedMinutesPerMonth: residual.measuredUsedMinutes,
      modeledNonExistingMinutesPerMonth: residual.modeledNonExistingMinutes,
    }
  } else if (countRate != null) {
    out.existingSeenRate = countRate
    calibration = { method: 'count', existingSeenRate: countRate }
  } else {
    delete out.existingSeenRate
    calibration = { method: 'unavailable', existingSeenRate: null }
  }

  return { inputs: out, pulledKeys, calibration }
}
