export type CdrIngestionRunKindError = {
  kind: string
  error: string
  /** Suno request path (origin + pathname) when the failure was an HTTP call. */
  requestUrl?: string
  requestParams?: Record<string, string>
}

import type { AppointmentWindowResult } from '../cdr/harvestState.js'
import type { CdrImportMechanismKey } from '../cdrImportMechanisms.js'

export type CdrIngestionRunAppointmentWindow = AppointmentWindowResult

/** Per-patient NOAH clinical harvest stats stored on `cdr_ingestion_run.errors_summary`. */
export type CdrIngestionRunPatientMeasurePatient = {
  patientEhrId: string
  noahSessionsPatientEhrId: string
  sessions: number
  actionsSeen: number
  actionsProjectable: number
  measuresWritten: number
  devicesEnriched: number
  skipped: number
  decodeFailures: number
  status: 'ok' | 'failed'
  error?: string
}

export type CdrClinicalMeasuresSyncRunResponse = {
  slug: string
  status: string
  finishedAt: string | null
  patientEhrId: string | null
  patientMeasurePatients: CdrIngestionRunPatientMeasurePatient[]
  fatal: string | null
}

export type CdrIngestionRunSummary = {
  slug: string
  status: string
  startedAt: string
  finishedAt: string | null
  recordsSeen: number
  recordsWritten: number
  recordsSkipped: number
  importMechanismKey: CdrImportMechanismKey
  countsByKind: {
    clinic: number
    ehr_user: number
    appointment_type: number
    patient: number
    patient_policy: number
    visit: number
    device: number
    noah_clinical: number
    invoice: number
    line_item: number
    payment: number
  }
  /** Rows processed per kind (includes re-imports where captures deduped). */
  countsSeenByKind: {
    clinic: number
    ehr_user: number
    appointment_type: number
    patient: number
    patient_policy: number
    visit: number
    device: number
    noah_clinical: number
    invoice: number
    line_item: number
    payment: number
  }
  /** Present when status is `partial` or `failed` and a harvest phase threw. */
  kindErrors: CdrIngestionRunKindError[]
  /** Per-window appointment harvest detail when the visit kind ran. */
  appointmentWindows: CdrIngestionRunAppointmentWindow[] | null
  /** Per-patient NOAH stats when clinical measures harvest ran. */
  patientMeasurePatients: CdrIngestionRunPatientMeasurePatient[]
}

export type CdrIngestionRunListResponse = {
  items: CdrIngestionRunSummary[]
}
