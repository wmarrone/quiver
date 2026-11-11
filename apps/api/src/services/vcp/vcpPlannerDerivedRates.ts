import { pooledDeclineRatePercent } from './vcpPlannerActiveDatabaseDeclineActuals'

function percent2(numerator: number | null, denominator: number | null): number | null {
  if (numerator == null || denominator == null) return null
  if (!Number.isFinite(denominator) || denominator === 0) return null
  if (!Number.isFinite(numerator)) return null
  return Math.round((numerator / denominator) * 10000) / 100
}

export type PlannerWindowRateInput = {
  opportunisticClosed: number | null
  opportunisticOpps: number | null
  testNoShow: number | null
  testCanceled: number | null
  testScheduled: number | null
  declineSeries: readonly { fellOutCount: number; priorActiveCount: number }[] | null
}

export type PlannerWindowRates = {
  opportunisticCloseRateActual: number | null
  testApptNoShowRateActual: number | null
  testApptCancelRateActual: number | null
  activeDatabaseDeclineRateActual: number | null
}

/** Close rate from the channel query: closed new patients ÷ (TPA + private). */
export function closeRateFromChannel(channel: {
  closedCountActual: number | null
  newPatientTpaCountActual: number | null
  newPatientPrivateCountActual: number | null
}): number | null {
  const closed = channel.closedCountActual
  const denominator =
    (channel.newPatientTpaCountActual ?? 0) + (channel.newPatientPrivateCountActual ?? 0)
  if (closed == null || denominator === 0) return null
  return Math.round((closed / denominator) * 10000) / 100
}

/** Rates both the snapshot assembler and the live actuals path must share. */
export function derivePlannerWindowRates(input: PlannerWindowRateInput): PlannerWindowRates {
  return {
    opportunisticCloseRateActual: percent2(input.opportunisticClosed, input.opportunisticOpps),
    testApptNoShowRateActual: percent2(input.testNoShow, input.testScheduled),
    testApptCancelRateActual: percent2(input.testCanceled, input.testScheduled),
    activeDatabaseDeclineRateActual:
      input.declineSeries == null ? null : pooledDeclineRatePercent(input.declineSeries),
  }
}
