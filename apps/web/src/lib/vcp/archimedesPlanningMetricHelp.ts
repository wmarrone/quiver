import { definitionById, type DefinitionId } from '@quiver/definitions'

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
  | 'opportunisticCloseRate'
  | 'testApptNoShowRate'
  | 'testApptCancelRate'
  | 'existingSeenRateCalibration'

const APPOINTMENT_GRAIN_SHOW_RATE_NOTE =
  'Appointment-grain outcomes will not tie out against opportunity-grain Show Rate — a patient with two bookings counts twice here but once in show rate.'

const PLANNING_ENTRY_IDS: Record<ArchimedesPlanningMetricKey, DefinitionId> = {
  showRateScheduledOpps: 'vcp.patient-opp-scheduled',
  showRateKeptOpps: 'vcp.patient-opp-kept',
  showRate: 'vcp.show-rate',
  testApptScheduled: 'vcp.test-appt-scheduled',
  testApptKept: 'vcp.test-appt-kept',
  testApptNoShow: 'vcp.test-appt-no-show',
  testApptCanceled: 'vcp.test-appt-canceled',
  opportunisticTests: 'vcp.opportunistic-opps',
  opportunisticClosed: 'vcp.opportunistic-closed',
  opportunisticShare: 'vcp.opportunistic-share',
  opportunisticCloseRate: 'vcp.opportunistic-close-rate',
  testApptNoShowRate: 'vcp.test-appt-no-show-rate',
  testApptCancelRate: 'vcp.test-appt-cancel-rate',
  existingSeenRateCalibration: 'vcp.existing-seen-rate',
}

/** Help copy for Archimedes Planner informational metrics. */
export function buildArchimedesPlanningMetricHelp(key: ArchimedesPlanningMetricKey): string {
  const copy = definitionById(PLANNING_ENTRY_IDS[key]).plainLanguage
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
