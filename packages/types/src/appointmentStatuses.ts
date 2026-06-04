export interface AppointmentStatusDefinition {
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized appointment / visit status keys for `cdr_visit.status`
 * (varchar). Phase-2 visit ingest stores the **key** string, not a numeric code.
 *
 * Suno `appointment.status` integers are mapped in the EHR adapter.
 */
export const APPOINTMENT_STATUSES: readonly AppointmentStatusDefinition[] = [
  {
    key: 'draft',
    name: 'Draft',
    description: 'Appointment is a draft.',
  },
  {
    key: 'unconfirmed',
    name: 'Unconfirmed',
    description: 'Appointment is not yet confirmed.',
  },
  {
    key: 'confirmed',
    name: 'Confirmed',
    description: 'Appointment is confirmed.',
  },
  {
    key: 'canceled',
    name: 'Canceled',
    description: 'Appointment was canceled.',
  },
  {
    key: 'no_show',
    name: 'No Show',
    description: 'Patient did not show for the appointment.',
  },
  {
    key: 'arrived',
    name: 'Arrived',
    description: 'Patient has arrived.',
  },
  {
    key: 'ready',
    name: 'Ready',
    description: 'Patient is ready to be seen.',
  },
  {
    key: 'rescheduled',
    name: 'Rescheduled',
    description: 'Appointment was rescheduled.',
  },
  {
    key: 'completed',
    name: 'Completed',
    description: 'Appointment is completed.',
  },
] as const

export type AppointmentStatusKey = (typeof APPOINTMENT_STATUSES)[number]['key']

export const APPOINTMENT_STATUS_BY_KEY: ReadonlyMap<string, AppointmentStatusDefinition> = new Map(
  APPOINTMENT_STATUSES.map((s) => [s.key, s]),
)

export function isAppointmentStatusKey(value: string): value is AppointmentStatusKey {
  return APPOINTMENT_STATUS_BY_KEY.has(value)
}
