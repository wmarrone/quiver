export const LAUNCH_LOOKUP_MAX_TODAYS_VISITS = 10
export const LAUNCH_LOOKUP_APPOINTMENT_ID_MAX_LEN = 20

/** Strict narrow visit summary returned by `GET /api/cdr/patients/:patientSlug/launch-lookup`. */
export type CdrLaunchLookupVisitItem = {
  slug: string
  scheduledAt: string | null
  /** Resolved IANA time zone actually used to evaluate "today" and format the time. */
  timeZone: string
  appointmentTypeName: string | null
  status: string | null
}

/** Wire response for `GET /api/cdr/patients/:patientSlug/launch-lookup` (200 OK). */
export type CdrLaunchLookupResponse = {
  workspaceAvailable: boolean
  visit: CdrLaunchLookupVisitItem | null
  todaysVisits: CdrLaunchLookupVisitItem[]
}
