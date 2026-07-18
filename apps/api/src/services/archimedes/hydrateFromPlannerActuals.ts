import type { ArchimedesInputs, ArchimedesLeverKey, VcpPlannerActualsResponse } from '@quiver/types'

function monthsForHorizon(horizon: VcpPlannerActualsResponse['horizon']): number {
  return horizon === 'T3' ? 3 : 12
}

export type ArchimedesHydrationResult = {
  inputs: ArchimedesInputs
  /** Lever keys populated from non-null org actuals for this window. */
  pulledKeys: ArchimedesLeverKey[]
}

/**
 * Map org planner actuals onto Archimedes monthly-rate inputs.
 * Non-null actuals win; otherwise keep `defaults` (typically DEFAULT_INPUTS).
 * Returns which lever keys were populated so the Planner can lock them on Current Numbers.
 */
export function hydrateArchimedesFromPlannerActuals(
  actuals: VcpPlannerActualsResponse,
  defaults: ArchimedesInputs,
): ArchimedesHydrationResult {
  const months = monthsForHorizon(actuals.horizon)
  const out: ArchimedesInputs = { ...defaults }
  const pulledKeys: ArchimedesLeverKey[] = []

  // Split the measured new-patient cohort into private vs TPA using the
  // managed-care HAID unit share as a proxy. The total new-patient rate is
  // ALWAYS conserved — we never invent extra patients on top of the measured
  // cohort. `availNew` + `tpaNew` == newPatientCount / months.
  const newPatientCount = actuals.facts.newPatientCount
  const tpaUnitPct = actuals.tpaUnitPercentActual
  const tpaShare = tpaUnitPct != null ? Math.min(Math.max(tpaUnitPct, 0), 100) / 100 : 0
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

  // TPA participation is driven entirely by org data: enabled only when the
  // window has TPA patients. No data (null or 0%) means the section is off.
  // tpaCloseRate stays at defaults — TPA status is only known for buyers, so
  // the close-rate denominator cannot be split from private opportunities.
  // `tpaNew` is split from the measured new-patient cohort above (conserving total).
  if (tpaUnitPct != null && tpaUnitPct > 0) {
    out.tpaEnabled = true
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

  return { inputs: out, pulledKeys }
}
