import type { NoahClinicalAction } from '../suno/noahClinicalAction'
import { routeNoahClinicalDataType } from '../suno/noahExportTypeMap'
import { buildMeasureCaptureFromClinicalAction } from '../suno/sunoPatientMeasureProjections'
import { parseNoahXmlToJson } from '../suno/sunoNoahXmlDecode'
import { NOAH_ES_CAPTURE_STRING_CAP_BYTES } from './noahEsLimits'

const RECOGNIZED_ROOTS = new Set([
  'HIMSAAudiometricStandard',
  'HIMSARemStandard',
  'AcousticImpedanceCompleteMeasurement',
  'QuickSIN',
])

export type NoahEsProjectedAction =
  | {
      kind: 'measure'
      clinical: NoahClinicalAction
      measure: NonNullable<ReturnType<typeof buildMeasureCaptureFromClinicalAction>>
    }
  | { kind: 'capture_only' }

/**
 * Project a stored action capture. Recognized HIMSA public-data documents use
 * the existing measure builders. Anything else, including an over-cap XML
 * document, stays capture-only. This does not decode a Suno action.
 */
export function projectNoahEsStoredAction(stored: unknown): NoahEsProjectedAction {
  const clinical = adaptNoahEsStoredAction(stored)
  if (clinical == null) return { kind: 'capture_only' }
  const measure = buildMeasureCaptureFromClinicalAction(clinical)
  if (measure == null) return { kind: 'capture_only' }
  const route = routeNoahClinicalDataType(
    { dataType: clinical.dataType, typeOfData: clinical.typeOfData },
    clinical.actionDescription,
    clinical.normalized,
  )
  if (route.target !== 'measure') return { kind: 'capture_only' }
  return { kind: 'measure', clinical, measure }
}

export function adaptNoahEsStoredAction(stored: unknown): NoahClinicalAction | null {
  if (stored == null || typeof stored !== 'object' || Array.isArray(stored)) return null
  const record = stored as Record<string, unknown>
  const actionId = stringField(record, 'actionId', 'ActionId')
  if (actionId == null) return null
  const normalized = publicDataNormalized(record)
  if (normalized == null) return null
  const root = Object.keys(normalized).find((key) => RECOGNIZED_ROOTS.has(key))
  if (root == null) return null
  const dataType = numberField(record, 'dataTypeCode', 'DataTypeCode')
  const actionDateRaw = stringField(record, 'actionDate', 'ActionDate')
  const actionDate = actionDateRaw != null ? parseNoahEsTimestamp(actionDateRaw) : null
  return {
    source: 'noah_es_api',
    canonicalEhrId: actionId.toLowerCase(),
    dataType,
    typeOfData: null,
    actionDescription: stringField(record, 'description', 'Description'),
    actionDate: actionDate != null && !Number.isNaN(actionDate.getTime()) ? actionDate : null,
    sessionDate: null,
    noahPatientGuid: stringField(record, 'patientId', 'PatientId'),
    sunoRowId: null,
    actionId: actionId.toLowerCase(),
    normalized,
    sourceUsed: 'legacy_b64',
    captureFields: {
      id: actionId.toLowerCase(),
      action_id: actionId.toLowerCase(),
      action_date: actionDateRaw,
      data_type: dataType,
      data_type_display: stringField(record, 'description', 'Description'),
      session_id: stringField(record, 'sessionId', 'SessionId'),
      patient_id: stringField(record, 'patientId', 'PatientId'),
    },
  }
}

/**
 * QA timestamps are `YYYY-MM-DDTHH:mm:ss` with no offset. The sample shows the
 * format, not the zone. This treats a value with no offset as UTC until one QA
 * action is compared with the time the Noah client displays. A value that
 * already has `Z` or a numeric offset keeps that offset.
 */
export function parseNoahEsTimestamp(raw: string): Date | null {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return null
  const noOffset = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/.exec(trimmed)
  const parsed = new Date(noOffset != null ? `${noOffset[1]}Z` : trimmed)
  if (Number.isNaN(parsed.getTime())) return null
  return parsed
}

function publicDataNormalized(record: Record<string, unknown>): Record<string, unknown> | null {
  const data = record.data ?? record.Data
  if (data == null || typeof data !== 'object' || Array.isArray(data)) return null
  const legacy =
    (data as Record<string, unknown>).legacyData ?? (data as Record<string, unknown>).LegacyData
  if (legacy == null || typeof legacy !== 'object' || Array.isArray(legacy)) return null
  const encoded =
    (legacy as Record<string, unknown>).base64EncodedData ??
    (legacy as Record<string, unknown>).Base64EncodedData
  if (typeof encoded !== 'string' || encoded.length === 0) return null
  let xml: string
  try {
    xml = Buffer.from(encoded, 'base64').toString('utf8')
  } catch {
    return null
  }
  if (Buffer.byteLength(xml, 'utf8') > NOAH_ES_CAPTURE_STRING_CAP_BYTES) return null
  const parsed = parseNoahXmlToJson(xml)
  if (parsed == null) return null
  return parsed
}

function stringField(record: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  }
  return null
}

function numberField(record: Record<string, unknown>, ...keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'number' && Number.isInteger(value)) return value
    if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value)
  }
  return null
}
