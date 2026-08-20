/** Informational Archimedes Planner metrics (Planning metrics panel). */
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

/** Help copy for Archimedes Planner informational metrics. */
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
