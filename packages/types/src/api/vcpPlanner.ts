import type { AdjustmentBuckets } from '../adjustmentTypeRoles.js'
import type { VcpActualsHorizon } from '../vcp/metrics.js'
import type { VcpPatientCohortMonthlySnapshot, VcpPlannerFacts } from '../vcp/facts.js'
import type { RptLocationMonthlyHoursSnapshot } from './rptProviderHours.js'

export type VcpPlannerActualsQuery = {
  horizon: VcpActualsHorizon
  /**
   * Scope actuals to one practice location. Omit for the whole practice rollup.
   * `0` is the unattributed bucket (rows with no resolvable location).
   * Mutually exclusive with `operatingUnitSlug` and `tagSlug`.
   */
  locationId?: number
  /**
   * Scope actuals to locations in this operating unit (practice-scoped slug).
   * Mutually exclusive with `locationId` and `tagSlug`.
   */
  operatingUnitSlug?: string
  /**
   * Scope actuals to locations carrying this tag (practice-scoped slug).
   * Filter-only; not a reconciling rollup. Mutually exclusive with `locationId`
   * and `operatingUnitSlug`.
   */
  tagSlug?: string
}

/** Which dimension scoped a planner actuals response. */
export type VcpPlannerActualsScopeKind = 'practice' | 'location' | 'operating_unit' | 'tag'

/** Metadata describing how actuals were scoped (for UI honesty disclosures). */
export type VcpPlannerActualsScope = {
  kind: VcpPlannerActualsScopeKind
  /** Number of location slices included in the rollup (0 for practice when using practice slice). */
  locationCount: number
  /**
   * True when unattributed activity (location id 0) is excluded from this rollup.
   * Unit and tag scopes always exclude unattributed; practice includes it.
   */
  excludesUnattributed: boolean
  /** Present when kind is operating_unit or tag. */
  slug?: string
  /** Present when kind is location (including the unattributed sentinel 0). */
  locationId?: number
}

export type VcpActiveDatabaseMonthlySnapshot = {
  /** YYYY-MM-DD UTC, first day of snapshot month */
  periodStart: string
  /** YYYY-MM-DD UTC, last day of snapshot month */
  periodEnd: string
  count: number
}

export type VcpRevenueMonthlySnapshot = {
  /** YYYY-MM-DD UTC, first day of snapshot month */
  periodStart: string
  /** YYYY-MM-DD UTC, last day of snapshot month */
  periodEnd: string
  /** Invoice total cents for the month. */
  revenueCents: number
  /** Whole USD per VCP metric convention. */
  revenue: number
  /** Amount deducted that month, by bucket. Sums to gross minus net for the month. */
  adjustmentBuckets: AdjustmentBuckets
}

export type VcpActiveDatabaseDeclineMonthlySnapshot = {
  /** YYYY-MM-DD UTC, first day of snapshot month */
  periodStart: string
  /** YYYY-MM-DD UTC, last day of snapshot month */
  periodEnd: string
  /** Patients who left the active set vs prior month. */
  fellOutCount: number
  /** Active database size at prior month snapshot (denominator). */
  priorActiveCount: number
  /** 0–100; null when priorActiveCount is 0. */
  declineRatePercent: number | null
}

/** Monthly new-patient counts by booked payer channel (appointment-type mapping). */
export type VcpNewPatientChannelMonthlySnapshot = {
  /** YYYY-MM-DD UTC, first day of snapshot month */
  periodStart: string
  /** YYYY-MM-DD UTC, last day of snapshot month */
  periodEnd: string
  /** New patients booked as private-pay or unmapped. */
  privateCount: number
  /** New patients booked as TPA. */
  tpaCount: number
}

/** How planner actuals were built when snapshot-read is enabled. */
export type VcpPlannerActualsSource = 'snapshot' | 'live'

export type VcpPlannerActualsResponse = {
  horizon: VcpActualsHorizon
  /** ISO-8601 when metrics were computed. */
  computedAt: string
  /** Inclusive period start (YYYY-MM-DD, UTC). */
  periodStart: string
  /** Inclusive period end (YYYY-MM-DD, UTC). */
  periodEnd: string
  /**
   * How this payload was built: `snapshot` from nightly primitives, or `live`
   * when the request fell back to CDR because a slice was missing/stale.
   */
  source?: VcpPlannerActualsSource
  /** How this response was scoped (practice / location / operating unit / tag). */
  scope?: VcpPlannerActualsScope
  practiceOrgCount: number
  practiceOrgSlugs: readonly string[]
  /** Total revenue in cents for the selected window. */
  revenueCents: number
  /** Whole USD per VCP metric convention; null when no practice orgs in rollup. */
  revenueActual: number | null
  /** Monthly revenue for the selected horizon; null when no practice orgs. */
  revenueMonthlySeries: readonly VcpRevenueMonthlySnapshot[] | null
  /** Window totals for the net figures. Revenue buckets are per month on the series. */
  breakdowns: {
    atp: AdjustmentBuckets
    privateAtp: AdjustmentBuckets
    tpaFit: AdjustmentBuckets
    tpaAddl: AdjustmentBuckets
  }
  /** Sum of HAID line-item quantities (whole units); null when no practice orgs in rollup. */
  totalUnitCountActual: number | null
  /** HAID units on managed-care invoices/payments (whole units); null when no practice orgs. */
  tpaUnitCountActual: number | null
  /** 0–100; null when no practice orgs or totalUnitCount is 0. */
  tpaUnitPercentActual: number | null
  /** Whole USD; null when no practice orgs or no qualifying HAID invoices. */
  averageTransactionPriceActual: number | null
  /** Whole USD for non-managed-care HAID invoices; null when none or no practice orgs. */
  privateAverageTransactionPriceActual: number | null
  /** Average mapped TPA fitting-fee line amount, whole USD; null when none. */
  tpaFitFeeActual: number | null
  /** Average mapped TPA add-on revenue per fitting-fee line, whole USD; null when none. */
  tpaAddlRevenueActual: number | null
  /** Snapshot at periodEnd (last completed month); null when no practice orgs in rollup. */
  activeDatabaseCountActual: number | null
  /** Monthly active-database counts for the selected horizon; null when no practice orgs. */
  activeDatabaseMonthlySeries: readonly VcpActiveDatabaseMonthlySnapshot[] | null
  /** Average monthly decline rate (0–100) for the selected horizon; null when no practice orgs. */
  activeDatabaseDeclineRateActual: number | null
  /** Monthly fell-out counts and decline rates; null when no practice orgs. */
  activeDatabaseDeclineMonthlySeries: readonly VcpActiveDatabaseDeclineMonthlySnapshot[] | null
  /** Sum of rolled-up monthly available hours across the horizon; null when no practice orgs. */
  hoursAvailableActual: number | null
  /** Monthly available hours rolled up across practice orgs; null when no practice orgs. */
  hoursAvailableMonthlySeries: readonly RptLocationMonthlyHoursSnapshot[] | null
  /** Sum of qualifying visit durations across the horizon, whole hours; null when none. */
  usedProviderHoursActual: number | null
  /** Monthly used provider hours rolled up across practice orgs; null when no practice orgs. */
  usedProviderHoursMonthlySeries: readonly RptLocationMonthlyHoursSnapshot[] | null
  /** Used ÷ available hours (0–100); null when either side is missing or available is zero. */
  utilizationActual: number | null
  /** Whole USD per hour; null when hours are zero or no practice orgs. */
  revenuePerHourActual: number | null
  /** Sum of scheduled patient opportunities across the horizon; null when no practice orgs. */
  patientOppScheduledCountActual: number | null
  /** Monthly scheduled patient opportunity counts; null when no practice orgs. */
  patientOppScheduledMonthlySeries: readonly VcpPatientCohortMonthlySnapshot[] | null
  /** Sum of completed patient opportunities (new + repurchase cohorts); null when no practice orgs. */
  patientOpportunityCountActual: number | null
  /** Monthly completed patient opportunity counts; null when no practice orgs. */
  patientOpportunityMonthlySeries: readonly VcpPatientCohortMonthlySnapshot[] | null
  /** Scheduled patients who completed (arrived/ready/completed) ÷ scheduled patient opportunities (0–100); null when scheduled is 0 or no practice orgs. */
  patientOppCompletedRateActual: number | null
  /**
   * Scheduled patient opportunities that reached arrived/ready/completed.
   * Numerator of {@link patientOppCompletedRateActual}; same patient-level cohort.
   */
  patientOppScheduledCompletedCountActual: number | null
  /**
   * Mapped testing appointments in the window (appointment grain, no cohort filter),
   * including no-shows and canceled. Statuses: scheduled hearing-test set plus canceled.
   */
  testApptScheduledCountActual: number | null
  /** Mapped testing appointments that reached arrived/ready/completed. */
  testApptKeptCountActual: number | null
  /** Mapped testing appointments with status no_show. */
  testApptNoShowCountActual: number | null
  /** Mapped testing appointments with status canceled. */
  testApptCanceledCountActual: number | null
  /** No-show testing appointments divided by scheduled (0–100). Null when none were scheduled. */
  testApptNoShowRateActual: number | null
  /** Canceled testing appointments divided by scheduled (0–100). Null when none were scheduled. */
  testApptCancelRateActual: number | null
  /**
   * Completed patient opportunities whose anchoring hearing-test event was not a
   * mapped testing/test_and_fit appointment type (opportunistic AUDG tests).
   */
  opportunisticOppCountActual: number | null
  /** Opportunistic opportunities with HAID sale within 90 days of the test. */
  opportunisticOppClosedCountActual: number | null
  /**
   * Opportunistic closes after reversals divided by opportunistic opportunities (0–100).
   * Null when there are no opportunities.
   */
  opportunisticCloseRateActual: number | null
  /**
   * Opportunistic opportunities as a percent of completed patient opportunities
   * (0–100); null when opportunity count is 0.
   */
  opportunisticOppSharePercentActual: number | null
  /** New-patient close rate (0–100): HAID sale within 90 days of first test ÷ new patients in window; null when no new patients. */
  closeRateActual: number | null
  /**
   * New patients whose first hearing-test appointment type is mapped to TPA.
   * Unmapped / AUDG-only tests count as private. Null when no practice orgs.
   */
  newPatientTpaCountActual: number | null
  /**
   * New patients whose first hearing-test appointment type is private-pay or unmapped.
   * Null when no practice orgs.
   */
  newPatientPrivateCountActual: number | null
  /** Closed new patients booked as TPA whose qualifying HAID sale was private-pay. */
  bookedTpaSoldPrivateCountActual: number | null
  /** Closed new patients booked as private whose qualifying HAID sale was TPA. */
  bookedPrivateSoldTpaCountActual: number | null
  /**
   * Booked-TPA fit rate (0–100): booked-TPA new patients with any HAID close within
   * 90 days ÷ booked-TPA new patients. Null when no booked-TPA new patients or no practice orgs.
   */
  tpaCloseRateActual: number | null
  /**
   * Monthly new-patient counts by booked payer channel over the actuals window.
   * Null when no practice orgs.
   */
  newPatientChannelMonthlySeries: readonly VcpNewPatientChannelMonthlySnapshot[] | null
  /** Repurchase rate (0–100): repurchase cohort opps with HAID sale within 90 days of test ÷ repurchase opps in window; null when no repurchase opps. */
  repurchaseRateActual: number | null
  /**
   * Repurchase closes after reversals. Numerator of the database repurchase rate.
   * Null when no practice orgs.
   */
  repurchasedCountActual: number | null
  /** Completed patient opportunities with no HAID sale within 90 days of the test (the close-rate window); null when no practice orgs. */
  patientTestedNotSoldCountActual: number | null
  /** Underlying cohort facts for planner metrics; null series when no practice orgs. */
  facts: VcpPlannerFacts
  /** Average minutes per existing patient (total visit time in window); null when no qualifying patients. */
  minutesSpentExistingActual: number | null
  /**
   * Distinct existing patients actually seen in the window (visit-time denominator).
   * Much smaller than the 18-month active database; used to calibrate the projection's
   * existing-visit load so it does not assume every database patient is seen. Null when none.
   */
  existingPatientsSeenActual: number | null
  /** Average minutes per new-patient helped (total visit time in 90-day window); null when none. */
  minutesSpentNewHelpedActual: number | null
  /** Average minutes per new-patient not-helped (total visit time in 90-day window); null when none. */
  minutesSpentNewNotHelpedActual: number | null
  /** Average minutes for helped new patients whose qualifying HAID invoice is managed-care; null when none. */
  minutesSpentTpaHelpedActual: number | null
}
