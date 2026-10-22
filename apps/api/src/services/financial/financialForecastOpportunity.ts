import { Brackets, type WhereExpressionBuilder } from 'typeorm'
import { testingAppointmentTypeSql } from '@quiver/definitions'

/** Dead bookings. Draft stays in. */
export const FINANCIAL_FORECAST_DEAD_VISIT_STATUSES = ['canceled', 'rescheduled'] as const

/**
 * Upcoming opportunity visit: Suno flags it an opportunity, or it is a testing appointment
 * (the same rule VCP show rate uses). A false or null flag is not authoritative. Canceled
 * and rescheduled visits are out. The forecast and the opportunity-visit list both use this.
 */
export function applyFinancialForecastOpportunityWhere(qb: WhereExpressionBuilder): void {
  qb.andWhere('(visit.status IS NULL OR visit.status NOT IN (:...forecastDeadStatuses))', {
    forecastDeadStatuses: [...FINANCIAL_FORECAST_DEAD_VISIT_STATUSES],
  }).andWhere(
    new Brackets((inner) => {
      inner
        .where('visit.isOpportunity = :forecastOpp', { forecastOpp: true })
        .orWhere(testingAppointmentTypeSql('apt'))
    }),
  )
}
