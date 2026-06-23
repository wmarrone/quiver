export const VCP_FACT_FIELDS = ['newPatientCount', 'repurchaseOppCount'] as const
export type VcpFactField = (typeof VCP_FACT_FIELDS)[number]

export type VcpFactDefinition = {
  field: VcpFactField
  label: string
  description: string
  cohortLabel: string
}

export const VCP_FACT_DEFINITIONS: readonly VcpFactDefinition[] = [
  {
    field: 'newPatientCount',
    label: 'NEW PATIENT COUNT',
    cohortLabel: 'New Patient Cohort',
    description:
      'Count of patients whose first-ever hearing test at the practice falls in each month of the selected T3 or T12 window (summed across months). Membership is stored per org and month; not limited to the planner horizon for the prior-test check.',
  },
  {
    field: 'repurchaseOppCount',
    label: 'REPURCHASE OPP COUNT',
    cohortLabel: 'Repurchase Cohort',
    description:
      'Count of patients in the repurchase cohort across months in the selected T3 or T12 window. Repurchase requires a prior hearing test at the practice and a most recent prior HAID purchase at least four years before the month’s test (mutually exclusive with new patient).',
  },
] as const

export type VcpPatientCohortMonthlySnapshot = {
  /** YYYY-MM-DD UTC, first day of snapshot month */
  periodStart: string
  /** YYYY-MM-DD UTC, last day of snapshot month */
  periodEnd: string
  count: number
}

export type VcpPlannerFacts = {
  /** Sum of new patient cohort members across the horizon; hydrates AV NEW. Null when no practice orgs. */
  newPatientCount: number | null
  /** Monthly new-patient cohort counts; powers the AV NEW trend chart. */
  newPatientCohortMonthlySeries: readonly VcpPatientCohortMonthlySnapshot[] | null
  /** Sum of repurchase cohort members across the horizon; repurchase-rate denominator. Null when no practice orgs. */
  repurchaseOppCount: number | null
  /** Monthly repurchase cohort opportunity counts; powers the Repurchase trend chart. */
  repurchaseCohortMonthlySeries: readonly VcpPatientCohortMonthlySnapshot[] | null
}

export function emptyVcpPlannerFacts(): VcpPlannerFacts {
  return {
    newPatientCount: null,
    newPatientCohortMonthlySeries: null,
    repurchaseOppCount: null,
    repurchaseCohortMonthlySeries: null,
  }
}
