import type { AppointmentWindowResult } from '@quiver/types'
import type {
  CdrIngestionRunAppointmentWindow,
  CdrIngestionRunKindError,
  CdrIngestionRunNoahKbImportStats,
  CdrIngestionRunPatientMeasurePatient,
} from '@quiver/types'

/** Sibling of `patient_measure_patients` — not a wrap of that array. */
export function extractPatientMeasurePatientsOmitted(
  errorsSummary: Record<string, unknown> | null,
): number {
  const omitted = errorsSummary?.omitted
  return typeof omitted === 'number' && omitted > 0 ? omitted : 0
}

export function extractPatientMeasurePatients(
  errorsSummary: Record<string, unknown> | null,
): CdrIngestionRunPatientMeasurePatient[] {
  const raw = errorsSummary?.patient_measure_patients
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry) => {
    if (entry == null || typeof entry !== 'object') return []
    const e = entry as Record<string, unknown>
    const patientEhrId = e.patientEhrId
    if (typeof patientEhrId !== 'string') return []
    return [
      {
        patientEhrId,
        noahSessionsPatientEhrId:
          typeof e.noahSessionsPatientEhrId === 'string'
            ? e.noahSessionsPatientEhrId
            : patientEhrId,
        sessions: typeof e.sessions === 'number' ? e.sessions : 0,
        actionsSeen: typeof e.actionsSeen === 'number' ? e.actionsSeen : 0,
        actionsProjectable: typeof e.actionsProjectable === 'number' ? e.actionsProjectable : 0,
        measuresWritten: typeof e.measuresWritten === 'number' ? e.measuresWritten : 0,
        devicesEnriched: typeof e.devicesEnriched === 'number' ? e.devicesEnriched : 0,
        skipped: typeof e.skipped === 'number' ? e.skipped : 0,
        decodeFailures: typeof e.decodeFailures === 'number' ? e.decodeFailures : 0,
        status: e.status === 'failed' ? 'failed' : 'ok',
        ...(typeof e.error === 'string' ? { error: e.error } : {}),
      },
    ]
  })
}

export function extractRunFatal(errorsSummary: Record<string, unknown> | null): string | null {
  const fatal = errorsSummary?.fatal
  return typeof fatal === 'string' && fatal.trim().length > 0 ? fatal.trim() : null
}

export function extractNoahKbImport(
  errorsSummary: Record<string, unknown> | null,
): CdrIngestionRunNoahKbImportStats | null {
  const raw = errorsSummary?.noah_kb_import
  if (raw == null || typeof raw !== 'object') return null
  const e = raw as Record<string, unknown>
  const scope = e.actionsSkippedByScope
  const scopeObj =
    scope != null && typeof scope === 'object' && !Array.isArray(scope)
      ? (scope as Record<string, unknown>)
      : null
  return {
    patientsSeen: typeof e.patientsSeen === 'number' ? e.patientsSeen : 0,
    patientsMatched: typeof e.patientsMatched === 'number' ? e.patientsMatched : 0,
    patientsSkipped: typeof e.patientsSkipped === 'number' ? e.patientsSkipped : 0,
    patientsAmbiguous: typeof e.patientsAmbiguous === 'number' ? e.patientsAmbiguous : 0,
    patientsMissingDob: typeof e.patientsMissingDob === 'number' ? e.patientsMissingDob : 0,
    patientsEmpty: typeof e.patientsEmpty === 'number' ? e.patientsEmpty : 0,
    noahPatientGuidWritten:
      typeof e.noahPatientGuidWritten === 'number' ? e.noahPatientGuidWritten : 0,
    actionsSeen: typeof e.actionsSeen === 'number' ? e.actionsSeen : 0,
    actionsProjectable: typeof e.actionsProjectable === 'number' ? e.actionsProjectable : 0,
    measuresWritten: typeof e.measuresWritten === 'number' ? e.measuresWritten : 0,
    actionsSkipped: typeof e.actionsSkipped === 'number' ? e.actionsSkipped : 0,
    decodeFailures: typeof e.decodeFailures === 'number' ? e.decodeFailures : 0,
    contentDedupSkips: typeof e.contentDedupSkips === 'number' ? e.contentDedupSkips : 0,
    actionsSkippedByScope: {
      fitg: typeof scopeObj?.fitg === 'number' ? scopeObj.fitg : 0,
      device: typeof scopeObj?.device === 'number' ? scopeObj.device : 0,
    },
    ...(typeof e.timezoneWarning === 'string' ? { timezoneWarning: e.timezoneWarning } : {}),
  }
}

export function extractKindErrors(
  errorsSummary: Record<string, unknown> | null,
): CdrIngestionRunKindError[] {
  const raw = errorsSummary?.kind_errors
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry) => {
    if (entry == null || typeof entry !== 'object') return []
    const kind = (entry as { kind?: unknown }).kind
    const error = (entry as { error?: unknown }).error
    if (typeof kind !== 'string' || typeof error !== 'string') return []
    const requestUrl = (entry as { requestUrl?: unknown }).requestUrl
    const requestParams = (entry as { requestParams?: unknown }).requestParams
    return [
      {
        kind,
        error,
        ...(typeof requestUrl === 'string' ? { requestUrl } : {}),
        ...(requestParams != null &&
        typeof requestParams === 'object' &&
        !Array.isArray(requestParams)
          ? { requestParams: requestParams as Record<string, string> }
          : {}),
      },
    ]
  })
}

export function extractAppointmentWindows(
  errorsSummary: Record<string, unknown> | null,
): CdrIngestionRunAppointmentWindow[] | null {
  const raw = errorsSummary?.appointment_windows
  if (!Array.isArray(raw) || raw.length === 0) return null
  return raw.flatMap((entry) => {
    if (entry == null || typeof entry !== 'object') return []
    const e = entry as Record<string, unknown>
    if (typeof e.from !== 'string' || typeof e.to !== 'string' || typeof e.phase !== 'string') {
      return []
    }
    return [
      {
        from: e.from,
        to: e.to,
        phase: e.phase as AppointmentWindowResult['phase'],
        seen: typeof e.seen === 'number' ? e.seen : 0,
        written: typeof e.written === 'number' ? e.written : 0,
        status: e.status === 'failed' ? 'failed' : 'ok',
        ...(typeof e.error === 'string' ? { error: e.error } : {}),
      },
    ]
  })
}
