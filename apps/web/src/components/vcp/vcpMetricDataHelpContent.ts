import {
  getVcpPlannerHydratedActual,
  VCP_EQUILIBRIUM_REQUIRED_ACTUAL_FIELDS,
  VCP_METRIC_DEFINITIONS,
  VCP_METRIC_FIELDS,
  type VcpMetricField,
  type VcpPlannerActualsResponse,
} from '@quiver/types'

export type VcpMetricDataHelpRow = {
  field: VcpMetricField
  metricLabel: string
  actual: string
}

const ACTUAL_NOT_HYDRATED = 'Not yet available from org data in v1.'
const EQUILIBRIUM_MANUAL_FALLBACK =
  ' Org data is unavailable for this window; you may enter a planning assumption on the card (session-only until plan persistence ships).'

export function buildVcpManualFallbackTooltip(metricLabel: string): string {
  return `Org data could not be calculated for ${metricLabel} in the selected window. Enter a planning assumption on the card so the equilibrium model can run. Session-only until plan persistence ships.`
}

const EQUILIBRIUM_FIELD_SET = new Set<VcpMetricField>(VCP_EQUILIBRIUM_REQUIRED_ACTUAL_FIELDS)

function withEquilibriumManualFallback(
  field: VcpMetricField,
  actuals: VcpPlannerActualsResponse,
  help: string,
): string {
  if (!EQUILIBRIUM_FIELD_SET.has(field)) {
    return help
  }
  if (getVcpPlannerHydratedActual(field, actuals) != null) {
    return help
  }
  return `${help}${EQUILIBRIUM_MANUAL_FALLBACK}`
}

const METRIC_DEFINITION_COPY: Partial<Record<VcpMetricField, string>> = {
  revenue: 'Total billed revenue for the selected trailing period.',
  availableNewPatientCount:
    'Count of available new-patient opportunities for the window; a new patient has no prior hearing test at the practice.',
  closeRate:
    'Percentage of new patient opportunities (not repurchase) that close to a hearing-aid sale.',
  averageTransactionPrice: 'Average transaction price for HAID invoices with positive total.',
  repurchaseRate:
    'Percent of eligible repurchase-cohort patients who purchase hearing aids within 90 days of the test.',
  hoursAvailable: 'Provider hours available for patient care.',
  minutesSpentExisting: 'Average total minutes spent per existing patient in the window.',
  minutesSpentNewHelped:
    'Average total minutes spent per new patient who received help (hearing-aid sale within 90 days).',
  minutesSpentNewNotHelped:
    'Average total minutes spent per new patient who did not receive help within 90 days.',
  activeDatabaseCount: 'Count of active patients in the database.',
  activeDatabaseDeclineRate: 'Monthly rate patients leave the 18-month active set vs prior month.',
  patientOppScheduledCount:
    'Distinct patients with a mapped testing or test-and-fit visit scheduled in each month who would qualify for the new patient or repurchase cohort if the visit completed (eligibility at scheduled_at; includes no-shows).',
  patientOpportunityCount:
    'Completed patient opportunities: patients in the new patient or repurchase cohort for each month (AUDG or mapped appointment types; mutually exclusive cohorts).',
  patientOppCompletedRate:
    'Scheduled patients whose visit reached arrived, ready, or completed status divided by scheduled patient opportunities for the window. Uses the same patient-level cohort as scheduled opportunities — not appointment-grain test visit counts.',
  patientTestedNotSoldCount: 'Patients tested but not sold (TNS).',
  averageTechLevel: 'Average technology level (ATL).',
  totalUnitCount: 'Total hearing aid units sold.',
  tpaUnitCount: 'Third-party administrator (TPA) units sold.',
  tpaUnitPercent: 'TPA units as a percentage of total units.',
  revenuePerHour: 'Revenue generated per available hour.',
}

function metricLabel(field: VcpMetricField): string {
  if (field === 'revenue') return 'REVENUE'
  return VCP_METRIC_DEFINITIONS.find((d) => d.field === field)?.label ?? field
}

function practiceRollupLabel(actuals: VcpPlannerActualsResponse): string {
  return actuals.practiceOrgCount === 1
    ? '1 practice org'
    : `${actuals.practiceOrgCount} practice orgs`
}

export function buildRevenueActualHelp(actuals: VcpPlannerActualsResponse): string {
  return `Sum of invoice totals by service date (issued_at) for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}); excludes draft and canceled invoices; rolled up across ${practiceRollupLabel(actuals)}. Use the trend chart on the card for month-by-month values.`
}

function buildUnitActualsHelp(actuals: VcpPlannerActualsResponse): string {
  return `Sum of HAID invoice line-item quantities for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}); excludes draft and canceled invoices; rolled up across ${practiceRollupLabel(actuals)}.`
}

function buildTpaUnitCountHelp(actuals: VcpPlannerActualsResponse): string {
  return `${buildUnitActualsHelp(actuals)} TPA units are HAID lines where the invoice or a linked payment has managed_care_plan set.`
}

function buildTpaUnitPercentHelp(actuals: VcpPlannerActualsResponse): string {
  return `TPA unit count divided by total unit count for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}), expressed as a percentage.`
}

function buildActiveDatabaseCountHelp(actuals: VcpPlannerActualsResponse): string {
  return `Snapshot at ${actuals.periodEnd} (last completed month in the ${actuals.horizon} window): distinct patients with completed, arrived, or ready visits in the prior 18 months; rolled up across ${practiceRollupLabel(actuals)}. Use the trend chart on the card for month-by-month values across ${actuals.periodStart} through ${actuals.periodEnd}.`
}

function buildActiveDatabaseDeclineRateHelp(actuals: VcpPlannerActualsResponse): string {
  return `Average monthly decline rate for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}): patients who fell out of the 18-month active set vs the prior month, divided by the prior month's active database (not the current month). New patients gained in a month do not reduce the rate. Rolled up across ${practiceRollupLabel(actuals)}. Use the trend chart on the card for fell-out counts and monthly decline rate %.`
}

function buildAverageTransactionPriceHelp(actuals: VcpPlannerActualsResponse): string {
  return `Average invoice total for HAID invoices with positive total for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}); excludes draft and canceled invoices and invoices with total ≤ 0; rolled up across ${practiceRollupLabel(actuals)}.`
}

function buildHoursAvailableHelp(actuals: VcpPlannerActualsResponse): string {
  return `Sum of monthly available provider hours for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}): nominal assigned hours per location from provider assignments (ignoring lunch, vacation, and blocks), rolled up across ${practiceRollupLabel(actuals)}. Edit assignments and monthly overrides from Locations → Provider hours. Use the trend chart for month-by-month values.`
}

function buildRevenuePerHourHelp(actuals: VcpPlannerActualsResponse): string {
  return `Total revenue for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}) divided by the sum of available provider hours for the same window, rounded to whole USD per hour; rolled up across ${practiceRollupLabel(actuals)}.`
}

function buildPatientOppScheduledCountHelp(actuals: VcpPlannerActualsResponse): string {
  return `Sum of distinct patients with mapped testing or test-and-fit visits scheduled in each month of ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}) who would qualify for the new patient or repurchase cohort at schedule time; includes no-shows; rolled up across ${practiceRollupLabel(actuals)}.`
}

function buildPatientOpportunityCountHelp(actuals: VcpPlannerActualsResponse): string {
  return `Sum of completed patient opportunities (new patient plus repurchase cohort members) across ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}); hearing tests via AUDG or mapped appointment types; rolled up across ${practiceRollupLabel(actuals)}.`
}

function buildPatientOppCompletedRateHelp(actuals: VcpPlannerActualsResponse): string {
  return `Scheduled patients whose visit reached arrived, ready, or completed status divided by scheduled patient opportunities for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}), expressed as a percentage. Numerator companion: patientOppScheduledCompletedCountActual (kept patient opportunities). Patient-level cohort — appointment-grain test visit outcomes in Planning metrics will not tie out against this show rate. Null when no scheduled opportunities in the window; rolled up across ${practiceRollupLabel(actuals)}.`
}

function buildPatientTestedNotSoldCountHelp(actuals: VcpPlannerActualsResponse): string {
  return `Count of completed patient opportunities (new patient plus repurchase cohort members) across ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}) with no hearing-aid sale within one calendar month of the test; hearing tests via AUDG or mapped appointment types; excludes draft and canceled invoices; rolled up across ${practiceRollupLabel(actuals)}.`
}

function buildCloseRateHelp(actuals: VcpPlannerActualsResponse): string {
  return `Percent of new-patient opportunities (first-ever hearing test in the window; excludes repurchase) that convert to a hearing-aid sale within 90 days of the test, for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}). Null when there are no new patients in the window; rolled up across ${practiceRollupLabel(actuals)}.`
}

function buildAvailableNewPatientCountHelp(actuals: VcpPlannerActualsResponse): string {
  return `Sum of new-patient cohort members for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}): patients whose first-ever hearing test at the practice falls in each month of the window; hearing tests via AUDG or mapped appointment types; rolled up across ${practiceRollupLabel(actuals)}. Use the trend chart on the card for month-by-month values.`
}

function buildRepurchaseRateHelp(actuals: VcpPlannerActualsResponse): string {
  return `Percent of repurchase cohort opportunities that convert to a hearing-aid sale within 90 days of the test, for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}). Repurchase requires a prior hearing test and a most recent prior HAID purchase at least four years before the test. Null when there are no repurchase opportunities in the window; rolled up across ${practiceRollupLabel(actuals)}. Use the trend chart on the card for monthly opportunity counts.`
}

function buildVisitTimeActualHelp(actuals: VcpPlannerActualsResponse, bucket: string): string {
  return `Average total scheduled visit time per patient for ${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon}): ${bucket}. Values are stored as minutes and displayed as hours and minutes (e.g. 1h 45m). Total visit time per patient is the sum of qualifying visit lengths; visit length uses scheduled slot duration (booked start/end), else appointment-type default — not actual encounter time (Arrived→Completed stamps are unreliable until close-out hygiene improves). Only completed, arrived, or ready visits with a provider assigned and a resolvable duration are included; rolled up across ${practiceRollupLabel(actuals)}.`
}

function buildMinutesSpentExistingHelp(actuals: VcpPlannerActualsResponse): string {
  return buildVisitTimeActualHelp(
    actuals,
    "existing patients — sum of visit lengths outside each patient's new-patient 90-day window (from first audiogram), averaged across patients with at least one such visit",
  )
}

function buildMinutesSpentNewHelpedHelp(actuals: VcpPlannerActualsResponse): string {
  return buildVisitTimeActualHelp(
    actuals,
    'new patients who purchased HAID within 90 days of their first audiogram — sum of visit lengths from first audiogram through 90 days, averaged across helped patients with at least one such visit',
  )
}

function buildMinutesSpentNewNotHelpedHelp(actuals: VcpPlannerActualsResponse): string {
  return buildVisitTimeActualHelp(
    actuals,
    'new patients who did not purchase HAID within 90 days of their first audiogram — sum of visit lengths from first audiogram through 90 days, averaged across not-helped patients with at least one such visit',
  )
}

export function buildVcpActualHelp(
  field: VcpMetricField,
  actuals: VcpPlannerActualsResponse | null,
): string {
  if (actuals == null) {
    if (field === 'revenue') {
      return 'Sum of invoice totals by service date for the selected T3 or T12 window; excludes draft and canceled invoices; rolled up across practice orgs in scope. The trend chart shows month-by-month values for the window.'
    }
    if (field === 'totalUnitCount') {
      return 'Sum of HAID invoice line-item quantities for the selected window; excludes draft and canceled invoices; rolled up across practice orgs in scope.'
    }
    if (field === 'tpaUnitCount') {
      return 'HAID units on invoices or payments with managed_care_plan (TPA) for the selected window; excludes draft and canceled invoices.'
    }
    if (field === 'tpaUnitPercent') {
      return 'TPA units as a percentage of total HAID units for the selected window.'
    }
    if (field === 'activeDatabaseCount') {
      return 'Snapshot at the last completed month in the selected period: distinct patients with completed, arrived, or ready visits in the prior 18 months; rolled up across practice orgs in scope. The trend chart shows month-by-month values for the T3 or T12 window.'
    }
    if (field === 'activeDatabaseDeclineRate') {
      return 'Average monthly decline rate over the T3 or T12 window: gross patients who left the 18-month active set vs the prior month, divided by the prior month active database. New patients gained do not reduce the rate. The trend chart shows fell-out counts and monthly decline rate %.'
    }
    if (field === 'averageTransactionPrice') {
      return 'Average invoice total for HAID invoices with positive total in the T3 or T12 window; excludes draft/canceled and total ≤ 0.'
    }
    if (field === 'hoursAvailable') {
      return 'Sum of monthly available provider hours across the T3 or T12 window from provider-to-location assignments. Edit from Locations → Provider hours.'
    }
    if (field === 'revenuePerHour') {
      return 'Total revenue for the T3 or T12 window divided by the sum of available provider hours for the same window, rounded to whole USD per hour.'
    }
    if (
      field === 'minutesSpentExisting' ||
      field === 'minutesSpentNewHelped' ||
      field === 'minutesSpentNewNotHelped'
    ) {
      return `${METRIC_DEFINITION_COPY[field] ?? 'VCP metric.'} Average total scheduled visit time per patient from org visit data for the selected window; displayed as hours and minutes.`
    }
    if (field === 'closeRate') {
      return `${METRIC_DEFINITION_COPY[field] ?? 'VCP metric.'} Org-hydrated from new-patient cohort and HAID sales within 90 days of first test.`
    }
    if (field === 'availableNewPatientCount') {
      return `${METRIC_DEFINITION_COPY[field] ?? 'VCP metric.'} Window total from new-patient cohort membership; org-hydrated. Use the trend chart for month-by-month values.`
    }
    if (field === 'repurchaseRate') {
      return `${METRIC_DEFINITION_COPY[field] ?? 'VCP metric.'} Org-hydrated from repurchase cohort and HAID sales within 90 days of test. Use the trend chart for monthly opportunity counts.`
    }
    if (field === 'patientTestedNotSoldCount') {
      return `${METRIC_DEFINITION_COPY[field] ?? 'VCP metric.'} Org-hydrated from completed patient opportunities with no HAID sale within one calendar month of the test.`
    }
    return `${METRIC_DEFINITION_COPY[field] ?? 'VCP metric.'} ${ACTUAL_NOT_HYDRATED}`
  }

  if (field === 'revenue') return buildRevenueActualHelp(actuals)
  if (field === 'totalUnitCount') return buildUnitActualsHelp(actuals)
  if (field === 'tpaUnitCount') return buildTpaUnitCountHelp(actuals)
  if (field === 'tpaUnitPercent') return buildTpaUnitPercentHelp(actuals)
  if (field === 'activeDatabaseCount') return buildActiveDatabaseCountHelp(actuals)
  if (field === 'activeDatabaseDeclineRate') {
    return withEquilibriumManualFallback(
      field,
      actuals,
      buildActiveDatabaseDeclineRateHelp(actuals),
    )
  }
  if (field === 'averageTransactionPrice') {
    return withEquilibriumManualFallback(field, actuals, buildAverageTransactionPriceHelp(actuals))
  }
  if (field === 'hoursAvailable') {
    return withEquilibriumManualFallback(field, actuals, buildHoursAvailableHelp(actuals))
  }
  if (field === 'revenuePerHour') return buildRevenuePerHourHelp(actuals)
  if (field === 'patientOppScheduledCount') return buildPatientOppScheduledCountHelp(actuals)
  if (field === 'patientOpportunityCount') return buildPatientOpportunityCountHelp(actuals)
  if (field === 'patientOppCompletedRate') return buildPatientOppCompletedRateHelp(actuals)
  if (field === 'patientTestedNotSoldCount') return buildPatientTestedNotSoldCountHelp(actuals)
  if (field === 'closeRate') {
    return withEquilibriumManualFallback(field, actuals, buildCloseRateHelp(actuals))
  }
  if (field === 'availableNewPatientCount') {
    return withEquilibriumManualFallback(field, actuals, buildAvailableNewPatientCountHelp(actuals))
  }
  if (field === 'repurchaseRate') {
    return withEquilibriumManualFallback(field, actuals, buildRepurchaseRateHelp(actuals))
  }
  if (field === 'minutesSpentExisting') {
    return withEquilibriumManualFallback(field, actuals, buildMinutesSpentExistingHelp(actuals))
  }
  if (field === 'minutesSpentNewHelped') {
    return withEquilibriumManualFallback(field, actuals, buildMinutesSpentNewHelpedHelp(actuals))
  }
  if (field === 'minutesSpentNewNotHelped') {
    return withEquilibriumManualFallback(field, actuals, buildMinutesSpentNewNotHelpedHelp(actuals))
  }

  return `${METRIC_DEFINITION_COPY[field] ?? 'VCP metric.'} ${ACTUAL_NOT_HYDRATED}`
}

/** Informational Archimedes Planner metrics (Planning metrics panel — not VCP card fields). */
export type ArchimedesPlanningMetricKey =
  | 'showRateScheduledOpps'
  | 'showRateKeptOpps'
  | 'showRate'
  | 'testApptScheduled'
  | 'testApptKept'
  | 'testApptNoShow'
  | 'testApptCanceled'
  | 'opportunisticTests'
  | 'opportunisticClosed'
  | 'opportunisticShare'
  | 'existingSeenRateCalibration'

const APPOINTMENT_GRAIN_SHOW_RATE_NOTE =
  'Appointment-grain outcomes will not tie out against opportunity-grain Show Rate — a patient with two bookings counts twice here but once in show rate.'

const ARCHIMEDES_PLANNING_METRIC_COPY: Record<ArchimedesPlanningMetricKey, string> = {
  showRateScheduledOpps:
    'Distinct patients with a mapped testing or test-and-fit visit scheduled in each month who would qualify for the new-patient or repurchase cohort at schedule time (includes no-shows). Patient-level — earliest qualifying hearing-test event that month.',
  showRateKeptOpps:
    'Scheduled patient opportunities (same cohort as above) whose visit reached arrived, ready, or completed status. Numerator companion to show rate (patientOppScheduledCompletedCountActual).',
  showRate:
    'Kept patient opportunities ÷ scheduled patient opportunities for the trailing window. Patient-level cohort; not comparable to appointment-grain test visit counts.',
  testApptScheduled:
    'Mapped testing appointments in the window (appointment grain). Includes canceled and still-booked visits. Counts appointments, not distinct patients.',
  testApptKept:
    'Mapped testing appointments that reached arrived, ready, or completed status. Appointment grain.',
  testApptNoShow: 'Mapped testing appointments with status no_show. Appointment grain.',
  testApptCanceled: 'Mapped testing appointments with status canceled. Appointment grain.',
  opportunisticTests:
    'Completed patient opportunities whose anchoring hearing test was not on a mapped testing / test-and-fit appointment type (opportunistic AUDG).',
  opportunisticClosed:
    'Opportunistic opportunities with a hearing-aid sale within 90 days of the test.',
  opportunisticShare:
    'Opportunistic opportunities as a percent of all completed patient opportunities in the window.',
  existingSeenRateCalibration:
    'Share of the active database actually seen for maintenance visits in a year. The Planner prefers a residual solve from measured used hours (after modelled new + repurchase load) so Current Actuals reconcile utilization; falls back to existing patients seen ÷ active database when residual inputs are missing.',
}

/** Help copy for Archimedes Planner informational metrics (not on VCP metric cards). */
export function buildArchimedesPlanningMetricHelp(key: ArchimedesPlanningMetricKey): string {
  const copy = ARCHIMEDES_PLANNING_METRIC_COPY[key]
  if (
    key === 'testApptScheduled' ||
    key === 'testApptKept' ||
    key === 'testApptNoShow' ||
    key === 'testApptCanceled'
  ) {
    return `${copy} ${APPOINTMENT_GRAIN_SHOW_RATE_NOTE}`
  }
  return copy
}

export function buildVcpMetricDataHelpRows(
  actuals: VcpPlannerActualsResponse | null,
): VcpMetricDataHelpRow[] {
  return VCP_METRIC_FIELDS.map((field) => ({
    field,
    metricLabel: metricLabel(field),
    actual: buildVcpActualHelp(field, actuals),
  }))
}
