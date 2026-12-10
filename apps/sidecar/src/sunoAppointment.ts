/** Single sidecar source of truth for Suno appointment route & appointment ID validation. */
export const SUNO_APPOINTMENT_ROUTE = '/patients/:patientId/appointments/:appointmentId'

/** Pinned to `@quiver/types` `LAUNCH_LOOKUP_APPOINTMENT_ID_MAX_LEN` by `launchUrl.test.ts`. */
export const SUNO_APPOINTMENT_ID_MAX_LEN = 20

export const SUNO_APPOINTMENT_ID_RE = new RegExp(`^\\d{1,${SUNO_APPOINTMENT_ID_MAX_LEN}}$`)

export function isValidSunoAppointmentId(candidate: unknown): candidate is string {
  return typeof candidate === 'string' && SUNO_APPOINTMENT_ID_RE.test(candidate)
}
