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

  // Split the measured new-patient cohort into private vs TPA. Prefer the
  // booked-channel share from appointment-type mapping; fall back to HAID
  // unit mix when channel counts are unavailable. Total is ALWAYS conserved
  // against facts.newPatientCount — `availNew` + `tpaNew` == total / months.
  // Monthly rates may be fractional (e.g. 13.8 people/mo); TPA share % is
  // derived by the engine/UI from these people counts, not stored as a %.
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

  // Existing-visit-load calibration. `timeOnExisting` is the average minutes per
  // existing patient ACTUALLY SEEN in the window, but the engine multiplies it by
  // the whole 18-month active database. Only a fraction of that database is seen
  // for maintenance in a year, so scale existing load by that measured share:
  //   existingSeenRate = (existingPatientsSeen, annualized) / activeDatabase
  // This makes the base line's existing load reconcile to real used hours instead
  // of over-saturating capacity. `existingSeenRate` is not a lever (structural
  // calibration), so it is not added to `pulledKeys`.
  if (
    actuals.existingPatientsSeenActual != null &&
    actuals.activeDatabaseCountActual != null &&
    actuals.activeDatabaseCountActual > 0
  ) {
    const annualizedSeen = actuals.existingPatientsSeenActual * (12 / months)
    out.existingSeenRate = Math.max(
      0,
      Math.min(24, annualizedSeen / actuals.activeDatabaseCountActual),
    )
  }

  // TPA participation is driven entirely by org data: enabled when booked-channel
  // or unit-mix share is positive. tpaCloseRate is hydrated from booked-TPA new
  // patients with any HAID close within 90 days when that rate is available.
  // `tpaNew` is split from the measured new-patient cohort above (conserving total).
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

  return { inputs: out, pulledKeys }
}
