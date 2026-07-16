import type { ArchimedesInputs, VcpPlannerActualsResponse } from '@quiver/types'

function monthsForHorizon(horizon: VcpPlannerActualsResponse['horizon']): number {
  return horizon === 'T3' ? 3 : 12
}

function orDefault<T>(value: T | null | undefined, fallback: T): T {
  return value != null ? value : fallback
}

/**
 * Map org planner actuals onto Archimedes monthly-rate inputs.
 * Non-null actuals win; otherwise keep `defaults` (typically DEFAULT_INPUTS).
 */
export function hydrateArchimedesFromPlannerActuals(
  actuals: VcpPlannerActualsResponse,
  defaults: ArchimedesInputs,
): ArchimedesInputs {
  const months = monthsForHorizon(actuals.horizon)
  const out: ArchimedesInputs = { ...defaults }

  const newPatientCount = actuals.facts.newPatientCount
  if (newPatientCount != null) {
    out.availNew = newPatientCount / months
  }

  if (actuals.hoursAvailableActual != null) {
    out.availableHours = actuals.hoursAvailableActual / months
  }

  out.closeRate = orDefault(actuals.closeRateActual, out.closeRate)
  out.atp = orDefault(actuals.averageTransactionPriceActual, out.atp)
  out.activeDatabase = orDefault(actuals.activeDatabaseCountActual, out.activeDatabase)

  if (actuals.activeDatabaseDeclineRateActual != null) {
    out.declineRate = actuals.activeDatabaseDeclineRateActual
    out.declineIsAnnual = true
  }

  if (actuals.repurchaseRateActual != null) {
    // Window % of repurchase opps closed → approximate monthly DB repurchase rate.
    out.repurchaseRate = actuals.repurchaseRateActual / months
  }

  out.timeNewHelped = orDefault(actuals.minutesSpentNewHelpedActual, out.timeNewHelped)
  out.timeNewNotHelped = orDefault(actuals.minutesSpentNewNotHelpedActual, out.timeNewNotHelped)
  out.timeOnExisting = orDefault(actuals.minutesSpentExistingActual, out.timeOnExisting)

  const tpaPct = actuals.tpaUnitPercentActual
  if (tpaPct != null && tpaPct > 0) {
    out.tpaEnabled = true
    if (tpaPct < 100) {
      const privateAvail = out.availNew
      out.tpaNew = privateAvail * (tpaPct / (100 - tpaPct))
    }
  }

  return out
}
