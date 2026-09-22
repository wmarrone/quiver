import { Brackets, type WhereExpressionBuilder } from 'typeorm'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'

/** Dead bookings. Draft stays in. */
export const FINANCIAL_FORECAST_DEAD_VISIT_STATUSES = ['canceled', 'rescheduled'] as const

export const FINANCIAL_FORECAST_HEARING_TEST_KEYS = QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS

export type FinancialForecastOpportunityInput = {
  isOpportunity: boolean | null
  quiverAppointmentTypeKey: string | null
  status: string | null
}

export function isFinancialForecastDeadVisitStatus(
  status: string | null | undefined,
): status is (typeof FINANCIAL_FORECAST_DEAD_VISIT_STATUSES)[number] {
  return (
    status != null &&
    (FINANCIAL_FORECAST_DEAD_VISIT_STATUSES as readonly string[]).includes(status)
  )
}

/**
 * Remaining-month opportunity: trust Suno `true`; also count VCP-mapped
 * testing / test_and_fit. False/null is not authoritative. Canceled and
 * rescheduled are out.
 */
export function isFinancialForecastOpportunity(row: FinancialForecastOpportunityInput): boolean {
  if (isFinancialForecastDeadVisitStatus(row.status)) return false
  if (row.isOpportunity === true) return true
  const key = row.quiverAppointmentTypeKey
  return key != null && (FINANCIAL_FORECAST_HEARING_TEST_KEYS as readonly string[]).includes(key)
}

/** Same rule as {@link isFinancialForecastOpportunity}, for the forecast query. */
export function applyFinancialForecastOpportunityWhere(qb: WhereExpressionBuilder): void {
  qb.andWhere('(visit.status IS NULL OR visit.status NOT IN (:...forecastDeadStatuses))', {
    forecastDeadStatuses: [...FINANCIAL_FORECAST_DEAD_VISIT_STATUSES],
  }).andWhere(
    new Brackets((inner) => {
      inner.where('visit.isOpportunity = :forecastOpp', { forecastOpp: true }).orWhere(
        'apt.quiverAppointmentTypeKey IN (:...forecastHearingTestKeys)',
        { forecastHearingTestKeys: [...FINANCIAL_FORECAST_HEARING_TEST_KEYS] },
      )
    }),
  )
}
