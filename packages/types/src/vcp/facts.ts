export const VCP_FACT_FIELDS = ['newPatientCount', 'repurchaseOppCount'] as const
export type VcpFactField = (typeof VCP_FACT_FIELDS)[number]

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
