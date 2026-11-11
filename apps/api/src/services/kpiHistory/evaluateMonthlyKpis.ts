import type { VcpPlannerActualsResponse } from '@quiver/types'
import {
  existingSeenRateCountPath,
  repurchaseRateMonthlyPercent,
} from '../archimedes/hydrateFromPlannerActuals'
import { assemblePlannerActuals } from '../vcp/vcpPlannerAssemble'
import type { TrailingMonthWindow } from '../vcp/vcpTrailingWindow'
import type { MonthlyKpiPrimitives } from '../../entities/RptOrgLocationMonthlyKpiSnapshot'
import { EVALUATOR_KPI_KIND } from './evaluateMonthlyKpiKinds'
import { plannerPrimitivesFromMonthly, poolMonthlyKpiPrimitives } from './poolMonthlyKpiPrimitives'

export type KpiNullReason =
  | 'mixed_versions_pending_recompute'
  | 'live_queue_closed_month'
  | 'no_data'

export type KpiHistoryCell = {
  value: number | null
  nullReason?: KpiNullReason
}

function blank(reason: KpiNullReason): KpiHistoryCell {
  return { value: null, nullReason: reason }
}

function cell(value: number | null): KpiHistoryCell {
  if (value == null || !Number.isFinite(value)) return blank('no_data')
  return { value }
}

function oneMonthWindow(year: number, month: number): TrailingMonthWindow {
  const start = new Date(Date.UTC(year, month - 1, 1))
  const end = new Date(Date.UTC(year, month, 0))
  const endExclusive = new Date(Date.UTC(year, month, 1))
  const iso = (date: Date) => date.toISOString().slice(0, 10)
  return {
    startInclusive: start,
    endInclusive: end,
    endExclusive,
    startDateInclusive: iso(start),
    endDateExclusive: iso(endExclusive),
    periodStart: iso(start),
    periodEnd: iso(end),
    salesThroughDateExclusive: iso(endExclusive),
  }
}

function hasPatientSource(actuals: VcpPlannerActualsResponse): boolean {
  const active = actuals.activeDatabaseCountActual ?? 0
  const privateCount = actuals.newPatientPrivateCountActual ?? 0
  const tpaCount = actuals.newPatientTpaCountActual ?? 0
  return active > 0 || privateCount > 0 || tpaCount > 0
}

function fromActuals(actuals: VcpPlannerActualsResponse): Record<string, number | null> {
  const bookedNew = hasPatientSource(actuals)
  return {
    'vcp.revenue-cents': actuals.revenueCents,
    'vcp.ha-units': actuals.totalUnitCountActual,
    'vcp.tpa-units': actuals.tpaUnitCountActual,
    'vcp.tpa-unit-percent': actuals.tpaUnitPercentActual,
    'vcp.atp': actuals.averageTransactionPriceActual,
    'vcp.private-atp': actuals.privateAverageTransactionPriceActual,
    'vcp.tpa-fit-fee': actuals.tpaFitFeeActual,
    'vcp.tpa-add-on': actuals.tpaAddlRevenueActual,
    'vcp.active-database': actuals.activeDatabaseCountActual,
    'vcp.decline-rate': actuals.activeDatabaseDeclineRateActual,
    'vcp.hours-available': actuals.hoursAvailableActual,
    'vcp.used-provider-hours': actuals.usedProviderHoursActual,
    'vcp.utilization': actuals.utilizationActual,
    'vcp.revenue-per-hour': actuals.revenuePerHourActual,
    'vcp.patient-opp-scheduled': actuals.patientOppScheduledCountActual,
    'vcp.patient-opportunity': actuals.patientOpportunityCountActual,
    'vcp.show-rate': actuals.patientOppCompletedRateActual,
    'vcp.patient-opp-kept': actuals.patientOppScheduledCompletedCountActual,
    'vcp.test-appt-scheduled': actuals.testApptScheduledCountActual,
    'vcp.test-appt-kept': actuals.testApptKeptCountActual,
    'vcp.test-appt-no-show': actuals.testApptNoShowCountActual,
    'vcp.test-appt-canceled': actuals.testApptCanceledCountActual,
    'vcp.test-appt-no-show-rate': actuals.testApptNoShowRateActual,
    'vcp.test-appt-cancel-rate': actuals.testApptCancelRateActual,
    'vcp.opportunistic-opps': actuals.opportunisticOppCountActual,
    'vcp.opportunistic-closed': actuals.opportunisticOppClosedCountActual,
    'vcp.opportunistic-close-rate': actuals.opportunisticCloseRateActual,
    'vcp.opportunistic-share': actuals.opportunisticOppSharePercentActual,
    'vcp.close-rate': actuals.closeRateActual,
    'vcp.new-patients': actuals.facts.newPatientCount,
    'vcp.new-patient-tpa': actuals.newPatientTpaCountActual,
    'vcp.new-patient-private': actuals.newPatientPrivateCountActual,
    'vcp.booked-tpa-sold-private': actuals.bookedTpaSoldPrivateCountActual,
    'vcp.booked-private-sold-tpa': actuals.bookedPrivateSoldTpaCountActual,
    'vcp.tpa-fit-rate': actuals.tpaCloseRateActual,
    'vcp.repurchase-opportunity': actuals.facts.repurchaseOppCount,
    'vcp.repurchase-rate': actuals.repurchaseRateActual,
    'vcp.repurchase-rate-monthly': repurchaseRateMonthlyPercent(actuals),
    'vcp.tested-not-sold-count': actuals.patientTestedNotSoldCountActual,
    'vcp.avail-new': bookedNew ? actuals.newPatientPrivateCountActual : null,
    'vcp.tpa-new': bookedNew ? actuals.newPatientTpaCountActual : null,
    'vcp.minutes-existing': actuals.minutesSpentExistingActual,
    'vcp.existing-patients-seen': actuals.existingPatientsSeenActual,
    'vcp.existing-seen-rate': existingSeenRateCountPath(actuals, 1),
    'vcp.minutes-new-helped': actuals.minutesSpentNewHelpedActual,
    'vcp.minutes-new-not-helped': actuals.minutesSpentNewNotHelpedActual,
    'vcp.minutes-tpa-helped': actuals.minutesSpentTpaHelpedActual,
  }
}

function financialCells(row: MonthlyKpiPrimitives): Record<string, number | null> {
  return {
    'financial.invoiced': row.invoicedCents,
    'financial.delivered': row.deliveredCents,
    'financial.delivered-unverified': row.deliveredUnverifiedCents,
    'financial.collected': row.collectedCents,
    'financial.adjustments': row.adjustmentCents,
    'financial.draft-payments': row.draftPaymentCents,
    'financial.refunds': row.refundCents,
    'financial.net-delivered': row.deliveredCents + row.adjustmentCents,
  }
}

/**
 * One pool, then one evaluation, for every scope.
 * `months` passed to Archimedes is 1, so a monthly rate is not divided by 3 or 12.
 */
export function evaluateMonthlyKpis(
  rows: readonly MonthlyKpiPrimitives[],
  input: { year: number; month: number; openMonth: boolean },
): Record<string, KpiHistoryCell> {
  const pooled = poolMonthlyKpiPrimitives(rows)
  const monthKey = `${input.year}-${input.month}`
  const actuals = assemblePlannerActuals(
    plannerPrimitivesFromMonthly(pooled.primitives, monthKey),
    {
      horizon: 'T3',
      computedAt: new Date(Date.UTC(input.year, input.month, 0)).toISOString(),
      window: oneMonthWindow(input.year, input.month),
      practiceOrgCount: 1,
      practiceOrgSlugs: [],
    },
  )
  const numbers = { ...fromActuals(actuals), ...financialCells(pooled.primitives) }
  const cells: Record<string, KpiHistoryCell> = {}
  for (const [id, kind] of Object.entries(EVALUATOR_KPI_KIND)) {
    if (kind === 'liveQueue') {
      cells[id] = blank(input.openMonth ? 'no_data' : 'live_queue_closed_month')
      continue
    }
    if (kind === 'practiceDistinct') {
      if (!pooled.activeDatabaseComplete) {
        cells[id] = blank('mixed_versions_pending_recompute')
        continue
      }
      const distinct = pooled.primitives.activeDatabasePracticeDistinct
      cells[id] = cell(distinct != null ? distinct : (numbers[id] ?? null))
      continue
    }
    cells[id] = cell(numbers[id] ?? null)
  }
  return cells
}
