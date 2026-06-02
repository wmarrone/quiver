import type { NoahDecodeSource } from './sunoNoahXmlDecode'
import { isRecord } from './guards'

export function extractNoahSessionPatientGuid(session: unknown): string | null {
  if (!isRecord(session)) return null
  const direct = session.patient_id ?? session.patientId
  if (typeof direct === 'string' && direct.includes('-')) return direct.trim()

  const sessionData = session.session_data ?? session.sessionData
  if (isRecord(sessionData)) {
    const inner = sessionData.patientId ?? sessionData.patient_id
    if (typeof inner === 'string' && inner.includes('-')) return inner.trim()
  }
  return null
}

export type SunoNoahSessionMeta = {
  session_id: string | number | null
  session_date: string | null
  patient_id: string | number | null
}

export type SunoNoahActionSlimCapture = {
  id: string | number | null
  action_id: string | number | null
  action_date: string | null
  action_description: string | null
  data_type: number | null
  data_type_display: string | null
  _session: SunoNoahSessionMeta
  normalized: Record<string, unknown> | null
  sourceUsed: NoahDecodeSource
}

export function buildSunoNoahSessionMeta(
  session: unknown,
  patientEhrId: string,
): SunoNoahSessionMeta {
  if (!isRecord(session)) {
    return { session_id: null, session_date: null, patient_id: patientEhrId }
  }
  const sessionId = session.session_id ?? session.id ?? session.sessionId ?? null
  const sessionDate =
    typeof session.session_date === 'string'
      ? session.session_date
      : typeof session.sessionDate === 'string'
        ? session.sessionDate
        : null
  const noahPatientGuid = extractNoahSessionPatientGuid(session)
  return {
    session_id: sessionId as string | number | null,
    session_date: sessionDate,
    patient_id: noahPatientGuid ?? patientEhrId,
  }
}

export function buildSunoNoahActionSlimCapture(
  action: unknown,
  sessionMeta: SunoNoahSessionMeta,
  normalized: Record<string, unknown> | null,
  sourceUsed: NoahDecodeSource,
): SunoNoahActionSlimCapture | null {
  if (!isRecord(action)) return null
  const id = action.id ?? null
  const actionId = action.action_id ?? null
  const actionDate = typeof action.action_date === 'string' ? action.action_date : null
  const dataType =
    typeof action.data_type === 'number'
      ? action.data_type
      : typeof action.data_type === 'string'
        ? parseInt(action.data_type, 10)
        : null
  return {
    id: id as string | number | null,
    action_id: actionId as string | number | null,
    action_date: actionDate,
    action_description:
      typeof action.action_description === 'string' ? action.action_description : null,
    data_type: Number.isFinite(dataType) ? dataType : null,
    data_type_display:
      typeof action.data_type_display === 'string' ? action.data_type_display : null,
    _session: sessionMeta,
    normalized,
    sourceUsed,
  }
}
