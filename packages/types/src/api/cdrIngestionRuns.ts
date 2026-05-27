export type CdrIngestionRunKindError = {
  kind: string
  error: string
  /** Suno request path (origin + pathname) when the failure was an HTTP call. */
  requestUrl?: string
  requestParams?: Record<string, string>
}

import type { AppointmentWindowResult } from '../cdr/harvestState.js'

export type CdrIngestionRunAppointmentWindow = AppointmentWindowResult

export type CdrIngestionRunSummary = {
  slug: string
  status: string
  startedAt: string
  finishedAt: string | null
  recordsSeen: number
  recordsWritten: number
  recordsSkipped: number
  countsByKind: {
    clinic: number
    ehr_user: number
    appointment_type: number
    patient: number
    patient_policy: number
    visit: number
  }
  /** Present when status is `partial` or `failed` and a harvest phase threw. */
  kindErrors: CdrIngestionRunKindError[]
  /** Per-window appointment harvest detail when the visit kind ran. */
  appointmentWindows: CdrIngestionRunAppointmentWindow[] | null
}

export type CdrIngestionRunListResponse = {
  items: CdrIngestionRunSummary[]
}
