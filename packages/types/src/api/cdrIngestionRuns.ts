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

/** NOAH KB XML batch import stats from `errors_summary.noah_kb_import`. */
export type CdrIngestionRunNoahKbImportStats = {
  patientsSeen: number
  patientsMatched: number
  patientsSkipped: number
  patientsAmbiguous: number
  patientsMissingDob: number
  patientsEmpty: number
  noahPatientGuidWritten: number
  actionsSeen: number
  actionsProjectable: number
  measuresWritten: number
  actionsSkipped: number
  decodeFailures: number
  contentDedupSkips: number
  actionsSkippedByScope: { fitg: number; device: number }
  timezoneWarning?: string
}

export type CdrClinicalMeasuresSyncRunResponse = {
  slug: string
  status: string
  finishedAt: string | null
  patientEhrId: string | null
  patientMeasurePatients: CdrIngestionRunPatientMeasurePatient[]
  /** Count of patients omitted after the still-array cap of 50. */
  patientMeasurePatientsOmitted?: number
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
  /** Uploaded file name for batch_file imports; empty for live EHR sync runs. */
  sourceRef: string
  countsByKind: {
    clinic: number
    ehr_user: number
    appointment_type: number
    tag: number
    managed_care_plan: number
    referral_source: number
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
    tag: number
    managed_care_plan: number
    referral_source: number
    patient: number
    patient_policy: number
    visit: number
    device: number
    noah_clinical: number
    invoice: number
    line_item: number
    payment: number
  }
  /** New fact rows created per kind. */
  countsCreatedByKind: {
    clinic: number
    ehr_user: number
    appointment_type: number
    tag: number
    managed_care_plan: number
    referral_source: number
    patient: number
    patient_policy: number
    visit: number
    device: number
    noah_clinical: number
    invoice: number
    line_item: number
    payment: number
  }
  /** Existing fact rows updated per kind. */
  countsUpdatedByKind: {
    clinic: number
    ehr_user: number
    appointment_type: number
    tag: number
    managed_care_plan: number
    referral_source: number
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
  /** Count of patients omitted after the still-array cap of 50. */
  patientMeasurePatientsOmitted?: number
  /** NOAH KB XML batch import stats when a file import run used that path. */
  noahKbImport: CdrIngestionRunNoahKbImportStats | null
  /** Top-level failure message for batch imports (parse error, DB error, etc.). */
  fatal: string | null
}

export type CdrIngestionRunListResponse = {
  items: CdrIngestionRunSummary[]
}
