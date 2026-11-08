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

function countBasedExistingSeenRate(
  actuals: VcpPlannerActualsResponse,
  months: number,
): number | null {
  if (
    actuals.existingPatientsSeenActual == null ||
    actuals.activeDatabaseCountActual == null ||
    actuals.activeDatabaseCountActual <= 0
  ) {
    return null
  }
  const annualizedSeen = actuals.existingPatientsSeenActual * (12 / months)
  return clamp(annualizedSeen / actuals.activeDatabaseCountActual, 0, 24)
}

/**
 * Solve existingSeenRate so measured used hours = modelled new + repurchase +
 * existing load. Mirrors month-1 load in simulateArchimedes.
 */
function residualExistingSeenRate(
  inputs: ArchimedesInputs,
  measuredUsedHoursPerMonth: number,
): { rate: number; measuredUsedMinutes: number; modeledNonExistingMinutes: number } | null {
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

  const minutesAvail = inputs.availableHours * 60
  // Capacity clipping makes the linear residual invalid — fall back.
  if (minutesAvail > 0 && newMin + repMin > minutesAvail + 1e-6) {
    return null
  }

  const measuredUsedMinutes = measuredUsedHoursPerMonth * 60
  const denom = inputs.activeDatabase * (inputs.timeOnExisting / 12)
  if (!(denom > 0)) return null

  const residual = measuredUsedMinutes - newMin - repMin
  // Negative residual: measured hours cannot cover modelled new+repurchase.
  // Clamp to 0 (data-quality signal that per-patient times are overstated).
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
 * Returns which lever keys were populated so the Planner can lock them on
 * Current Actuals, plus a diagnostic for how existingSeenRate was calibrated.
 */
export function hydrateArchimedesFromPlannerActuals(
  actuals: VcpPlannerActualsResponse,
  defaults: ArchimedesInputs,
  monthsOverride?: number,
): ArchimedesHydrationResult {
  const months = monthsOverride ?? monthsForHorizon(actuals.horizon)
  const out: ArchimedesInputs = { ...defaults }
  const pulledKeys: ArchimedesPulledKey[] = []

  // Split the measured new-patient cohort into private vs TPA. Prefer the
  // booked-channel share from appointment-type mapping; fall back to HAID
  // unit mix when channel counts are unavailable. That fallback is the billed
  // channel, so the demand split then mixes the two axes. Total is ALWAYS conserved
  // against facts.newPatientCount — `availNew` + `tpaNew` == total / months.
  const newPatientCount = actuals.facts.newPatientCount
  const tpaUnitPct = actuals.tpaUnitPercentActual
  const channelTpa = actuals.newPatientTpaCountActual
  const channelPriv = actuals.newPatientPrivateCountActual
  const channelTotal = channelTpa != null && channelPriv != null ? channelTpa + channelPriv : null
  const tpaShare =
    channelTotal != null && channelTotal > 0
      ? channelTpa! / channelTotal
      : tpaUnitPct != null
        ? Math.min(Math.max(tpaUnitPct, 0), 100) / 100
        : 0
  if (newPatientCount != null) {
    const totalNewPerMonth = newPatientCount / months
    out.availNew = totalNewPerMonth * (1 - tpaShare)
    pulledKeys.push('availNew')
    if (tpaShare > 0) {
      out.tpaNew = totalNewPerMonth * tpaShare
      pulledKeys.push('tpaNew')
    }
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

  // Prefer private-pay ATP so managed-care sales do not dilute the private lever.
  const atpActual =
    actuals.privateAverageTransactionPriceActual ?? actuals.averageTransactionPriceActual
  if (atpActual != null) {
    out.atp = atpActual
    pulledKeys.push('atp')
  }

  if (actuals.activeDatabaseCountActual != null) {
    out.activeDatabase = actuals.activeDatabaseCountActual
    pulledKeys.push('activeDatabase')
  }

  if (actuals.activeDatabaseDeclineRateActual != null) {
    out.declineRate = actuals.activeDatabaseDeclineRateActual
    out.declineIsAnnual = true
    pulledKeys.push('declineRate')
  }

  if (actuals.repurchaseRateActual != null) {
    // Window % of repurchase opps closed → approximate monthly DB repurchase rate.
    out.repurchaseRate = actuals.repurchaseRateActual / months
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

  // TPA participation is driven entirely by org data: enabled when booked-channel
  // or unit-mix share is positive. tpaCloseRate is hydrated from booked-TPA new
  // patients with any HAID close within 90 days when that rate is available.
  if (tpaShare > 0) {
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

  // Calibrate existingSeenRate last — needs fully hydrated inputs.
  const countRate = countBasedExistingSeenRate(actuals, months)
  const measuredUsedHoursPerMonth =
    actuals.usedProviderHoursActual != null ? actuals.usedProviderHoursActual / months : null
  const residual =
    measuredUsedHoursPerMonth != null
      ? residualExistingSeenRate(out, measuredUsedHoursPerMonth)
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
    const fallback = out.existingSeenRate ?? 1
    calibration = { method: 'count', existingSeenRate: fallback }
  }

  return { inputs: out, pulledKeys, calibration }
}
