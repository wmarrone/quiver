/**
 * Sentences that more than one catalog entry uses. An entry composes these
 * constants into its plain language. The shared-sentence test fails when two
 * entries share a sentence that is not one of these.
 */

export const NOT_YET_REFLECTED = 'Not yet reflected in reported numbers.'

export const RETURN_MONTH =
  'Returns count in the month they post, so one month does not tie to its own new patients, and a short window can go below zero.'

export const COUNTS_ON_DELIVERY =
  'Revenue, units, and average transaction price count on delivery instead.'

export const TESTED_NOT_SOLD_IS =
  'A patient with a qualifying first hearing test and no hearing-aid sale in the same 90-day window as close rate is tested-not-sold.'

export const SALE_THROUGH_DAY_89 =
  'A sale on the test day through day 89 is a close and is not tested-not-sold.'

export const SALE_ON_DAY_90 =
  'A sale on day 90 is not a close, and the patient stays tested-not-sold.'

export const NO_PATIENT_IS_BOTH = 'No patient is both.'

export const REVERSAL_ADDS_TESTED_NOT_SOLD =
  'A close reversal adds the patient to tested-not-sold in the month of the return.'

export const REPURCHASE_NOT_A_PRIOR_PURCHASE =
  'A hearing-aid line returned before the test day is not a prior purchase.'

export const REPURCHASE_RETURN_KEEPS_COHORT =
  'A return after the test day does not change that month\u2019s cohort.'

export const REPURCHASE_RETURNED_ONLY_PURCHASE =
  'A patient whose only prior purchase was returned has a prior test, so they are not a new patient, and they are not a repurchase opportunity either.'

export const REPURCHASE_WINDOW_COUNT =
  'Count of patients in the repurchase cohort across months in the selected window.'

export const REPURCHASE_REQUIRES_PRIOR_PURCHASE =
  'Repurchase requires a prior hearing test at the practice and a most recent prior hearing-aid purchase at least four years before the month\u2019s test.'

export const SCHEDULED_TESTING_IN_WINDOW =
  'Mapped testing appointments in the window (appointment grain).'

export const INCLUDES_CANCELED_AND_BOOKED = 'Includes canceled and still-booked visits.'

export const COUNTS_APPOINTMENTS = 'Counts appointments, not distinct patients.'

export const KEPT_TESTING_REACHED =
  'Mapped testing appointments that reached arrived, ready, or completed status.'

export const APPOINTMENT_GRAIN = 'Appointment grain.'

export const UNDELIVERED_AID_NOT_A_UNIT = 'An undelivered aid is not a unit yet.'

export const NOT_FOLDED_INTO_COLLECTED = 'They are not folded into collected.'

export const PROVIDER_HOURS_AVAILABLE = 'Provider hours available for patient care each month.'

export const PROVIDER_HOURS_USED = 'Provider hours currently used for patient care each month.'

export const INCOMPLETE_VISIT_FEE_EXCLUDED =
  'A fee on a visit that is not completed does not count.'

export const LOWER_RATE_IS_BETTER = 'A lower rate is better.'

export const NULL_WHEN_NONE_SCHEDULED = 'Null when none were scheduled.'

export const UNMAPPED_COUNTS_AS_PRIVATE = 'Unmapped and audiogram-only tests count as private.'

export const LEVER_IS_COUNT_OVER_MONTHS =
  'The Planner lever is that count divided by the number of months.'

export const LATER_RETURN_DOES_NOT_MOVE_MINUTES = 'A later return does not move these minutes.'

export const SHARED_SENTENCES: readonly string[] = [
  NOT_YET_REFLECTED,
  RETURN_MONTH,
  COUNTS_ON_DELIVERY,
  TESTED_NOT_SOLD_IS,
  SALE_THROUGH_DAY_89,
  SALE_ON_DAY_90,
  NO_PATIENT_IS_BOTH,
  REVERSAL_ADDS_TESTED_NOT_SOLD,
  REPURCHASE_NOT_A_PRIOR_PURCHASE,
  REPURCHASE_RETURN_KEEPS_COHORT,
  REPURCHASE_RETURNED_ONLY_PURCHASE,
  REPURCHASE_WINDOW_COUNT,
  REPURCHASE_REQUIRES_PRIOR_PURCHASE,
  SCHEDULED_TESTING_IN_WINDOW,
  INCLUDES_CANCELED_AND_BOOKED,
  COUNTS_APPOINTMENTS,
  KEPT_TESTING_REACHED,
  APPOINTMENT_GRAIN,
  UNDELIVERED_AID_NOT_A_UNIT,
  NOT_FOLDED_INTO_COLLECTED,
  PROVIDER_HOURS_AVAILABLE,
  PROVIDER_HOURS_USED,
  INCOMPLETE_VISIT_FEE_EXCLUDED,
  LOWER_RATE_IS_BETTER,
  NULL_WHEN_NONE_SCHEDULED,
  UNMAPPED_COUNTS_AS_PRIVATE,
  LEVER_IS_COUNT_OVER_MONTHS,
  LATER_RETURN_DOES_NOT_MOVE_MINUTES,
]
