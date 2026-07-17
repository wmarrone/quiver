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

  const newPatientCount = actuals.facts.newPatientCount
  if (newPatientCount != null) {
    out.availNew = newPatientCount / months
    pulledKeys.push('availNew')
  }

  if (actuals.hoursAvailableActual != null) {
    out.availableHours = actuals.hoursAvailableActual / months
    pulledKeys.push('availableHours')
  }

  if (actuals.closeRateActual != null) {
    out.closeRate = actuals.closeRateActual
    pulledKeys.push('closeRate')
  }

  if (actuals.averageTransactionPriceActual != null) {
    out.atp = actuals.averageTransactionPriceActual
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
  const tpaPct = actuals.tpaUnitPercentActual
  if (tpaPct != null && tpaPct > 0) {
    out.tpaEnabled = true
    if (tpaPct < 100) {
      const privateAvail = out.availNew
      out.tpaNew = privateAvail * (tpaPct / (100 - tpaPct))
      pulledKeys.push('tpaNew')
    }
  } else {
    out.tpaEnabled = false
  }

  return { inputs: out, pulledKeys }
}
