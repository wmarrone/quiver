import type { DataSource } from 'typeorm'
import { materializeOrgMonth } from '../vcp/vcpPlannerPatientCohortFacts'
import type { CalendarMonth } from './rptProviderHoursService'
import { enumerateCalendarMonths } from './rptProviderHoursService'

export class RptPatientCohortsService {
  constructor(private readonly dataSource: DataSource) {}

  async ensureOrgMonths(orgId: number, months: readonly CalendarMonth[]): Promise<void> {
    for (const { year, month } of months) {
      await materializeOrgMonth(this.dataSource, orgId, year, month)
    }
  }

  async recomputeOrgMonths(orgId: number, from: CalendarMonth, to: CalendarMonth): Promise<void> {
    const months = enumerateCalendarMonths(from, to)
    await this.ensureOrgMonths(orgId, months)
  }
}

export function createRptPatientCohortsService(dataSource: DataSource): RptPatientCohortsService {
  return new RptPatientCohortsService(dataSource)
}
