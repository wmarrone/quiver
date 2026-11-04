import type { DataSource } from 'typeorm'
import type { VcpPatientCohortMonthlySnapshot } from '@quiver/types'
import { checkOrgCohortWatermarks } from './vcpPlannerPatientCohortFacts'
import {
  queryOpportunityCountsFromMembership,
  queryScheduledOpportunityCountsForWindow,
} from './vcpPatientOpportunityQueries'
import type { TrailingMonthWindow } from './vcpTrailingWindow'

export type VcpPlannerPatientOpportunityParams = {
  orgIds: readonly number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerPatientOpportunityActuals = {
  patientOppScheduledCountActual: number | null
  patientOppScheduledMonthlySeries: readonly VcpPatientCohortMonthlySnapshot[] | null
  patientOpportunityCountActual: number | null
  patientOpportunityMonthlySeries: readonly VcpPatientCohortMonthlySnapshot[] | null
  patientOppCompletedRateActual: number | null
  /** Numerator of patientOppCompletedRateActual (same patient-level cohort). */
  patientOppScheduledCompletedCountActual: number | null
}

export function computeCompletedRatePercent(
  scheduledCompletedCount: number,
  scheduledCount: number,
): number | null {
  if (scheduledCount === 0) {
    return null
  }
  return Math.round((scheduledCompletedCount / scheduledCount) * 10000) / 100
}

export async function queryVcpPlannerPatientOpportunityActuals(
  dataSource: DataSource,
  params: VcpPlannerPatientOpportunityParams,
): Promise<VcpPlannerPatientOpportunityActuals> {
  if (params.orgIds.length === 0) {
    return {
      patientOppScheduledCountActual: null,
      patientOppScheduledMonthlySeries: null,
      patientOpportunityCountActual: null,
      patientOpportunityMonthlySeries: null,
      patientOppCompletedRateActual: null,
      patientOppScheduledCompletedCountActual: null,
    }
  }

  await checkOrgCohortWatermarks(dataSource, params.orgIds, params.window)

  const [scheduledActuals, opportunityActuals] = await Promise.all([
    queryScheduledOpportunityCountsForWindow(
      dataSource,
      params.orgIds,
      params.window,
      params.locationIds,
    ),
    queryOpportunityCountsFromMembership(
      dataSource,
      params.orgIds,
      params.window,
      params.locationIds,
    ),
  ])

  return {
    patientOppScheduledCountActual: scheduledActuals.patientOppScheduledCount,
    patientOppScheduledMonthlySeries: scheduledActuals.patientOppScheduledMonthlySeries,
    patientOpportunityCountActual: opportunityActuals.patientOpportunityCount,
    patientOpportunityMonthlySeries: opportunityActuals.patientOpportunityMonthlySeries,
    patientOppCompletedRateActual: computeCompletedRatePercent(
      scheduledActuals.patientOppScheduledCompletedCount,
      scheduledActuals.patientOppScheduledCount,
    ),
    patientOppScheduledCompletedCountActual: scheduledActuals.patientOppScheduledCompletedCount,
  }
}
