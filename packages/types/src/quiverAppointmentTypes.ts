export interface QuiverAppointmentTypeDefinition {
  readonly key: string
  readonly name: string
  readonly description: string
}

/** Standardized Quiver appointment categories mapped from clinic EHR types. */
export const QUIVER_APPOINTMENT_TYPES: readonly QuiverAppointmentTypeDefinition[] = [
  {
    key: 'testing',
    name: 'Testing',
    description: 'Hearing evaluation or testing appointment.',
  },
  {
    key: 'fitting',
    name: 'Fitting',
    description: 'Hearing aid fitting or delivery appointment.',
  },
  {
    key: 'test_and_fit',
    name: 'Test and Fit',
    description: 'Combined hearing test and fit appointment.',
  },
  {
    key: 'other',
    name: 'Other',
    description: 'All other appointment types.',
  },
] as const

export type QuiverAppointmentTypeKey = (typeof QUIVER_APPOINTMENT_TYPES)[number]['key']

export const QUIVER_APPOINTMENT_TYPE_BY_KEY: ReadonlyMap<string, QuiverAppointmentTypeDefinition> =
  new Map(QUIVER_APPOINTMENT_TYPES.map((t) => [t.key, t]))

/** Appointment types that count as a hearing test for VCP cohort logic. */
export const QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS = ['testing', 'test_and_fit'] as const

export type QuiverHearingTestAppointmentTypeKey =
  (typeof QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS)[number]

export function isQuiverAppointmentTypeKey(value: string): value is QuiverAppointmentTypeKey {
  return QUIVER_APPOINTMENT_TYPE_BY_KEY.has(value)
}
