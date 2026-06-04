import {
  VCP_METRIC_DEFINITIONS,
  VCP_METRIC_FIELDS,
  type VcpActualsHorizon,
  type VcpMetricField,
  type VcpPlannerActualsResponse,
} from '@quiver/types'

export type VcpMetricDataHelpRow = {
  field: VcpMetricField
  metricLabel: string
  actual: string
  projected: string
  goal: string
}

const PROJECTED_V1 = 'Not calculated in v1.'
const GOAL_V1 = 'Manual entry only; not saved in v1.'
const ACTUAL_NOT_HYDRATED = 'Not yet available from org data in v1.'

const METRIC_DEFINITION_COPY: Partial<Record<VcpMetricField, string>> = {
  revenue: 'Total billed revenue for the selected trailing period.',
  availableNewPatientCount: 'Average count of new patient activity opportunities.',
  closeRate: 'Percentage of new patient opportunities that close to a sale.',
  averageTransactionPrice: 'Average transaction price for closed new patient sales.',
  repurchaseRate: 'Percentage of existing patients who repurchase in the period.',
  hoursAvailable: 'Provider hours available for patient care.',
  minutesSpentExisting: 'Minutes spent with existing patients.',
  minutesSpentNewHelped: 'Minutes spent with new patients who received help.',
  minutesSpentNewNotHelped: 'Minutes spent with new patients who did not receive help.',
  activeDatabaseCount: 'Count of active patients in the database.',
  activeDatabaseDeclineRate: 'Annual rate of decline in the active patient database.',
  totalAddressableMarketCount: 'Total addressable market patient count.',
  competitiveScore: 'Competitive positioning score for the market.',
  patientLeadCount: 'Count of patient leads in the funnel.',
  patientScheduledCount: 'Count of patients scheduled for appointments.',
  patientOpportunityCount: 'Count of patient opportunities in the funnel.',
  patientTestedNotSoldCount: 'Patients tested but not sold (TNS).',
  leakageRate: 'Percentage of funnel volume lost before close.',
  averageTechLevel3Plus: 'Average technician level (3+ ATL).',
  totalUnitCount: 'Total hearing aid units sold.',
  tpaUnitCount: 'Third-party administrator (TPA) units sold.',
  tpaUnitPercent: 'TPA units as a percentage of total units.',
  revenuePerHour: 'Revenue generated per available hour.',
}

function metricLabel(field: VcpMetricField): string {
  if (field === 'revenue') return 'REVENUE'
  return VCP_METRIC_DEFINITIONS.find((d) => d.field === field)?.label ?? field
}

export function buildRevenueActualHelp(actuals: VcpPlannerActualsResponse): string {
  const practiceLabel =
    actuals.practiceOrgCount === 1 ? '1 practice org' : `${actuals.practiceOrgCount} practice orgs`
  return `Sum of invoice totals by service date (issued_at) for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}); excludes draft and canceled invoices; rolled up across ${practiceLabel}.`
}

export function buildVcpMetricDataHelpRows(
  actuals: VcpPlannerActualsResponse | null,
): VcpMetricDataHelpRow[] {
  return VCP_METRIC_FIELDS.map((field) => ({
    field,
    metricLabel: metricLabel(field),
    actual:
      field === 'revenue' && actuals != null
        ? buildRevenueActualHelp(actuals)
        : field === 'revenue'
          ? 'Sum of invoice totals by service date for the selected T3 or T12 window; excludes draft and canceled invoices; rolled up across practice orgs in scope.'
          : `${METRIC_DEFINITION_COPY[field] ?? 'VCP metric.'} ${ACTUAL_NOT_HYDRATED}`,
    projected: PROJECTED_V1,
    goal: GOAL_V1,
  }))
}

export function horizonLabel(horizon: VcpActualsHorizon): string {
  return horizon === 'T3' ? 'T3 (3 months)' : 'T12 (12 months)'
}
