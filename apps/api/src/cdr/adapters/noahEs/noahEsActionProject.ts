import type { NoahClinicalAction } from '../suno/noahClinicalAction'
import { routeNoahClinicalDataType } from '../suno/noahExportTypeMap'
import { buildMeasureCaptureFromClinicalAction } from '../suno/sunoPatientMeasureProjections'
import { isNoahParseRejection } from '@quiver/types'
import { decodeBase64Utf8, isParsedNoahXml, parseNoahXmlToJson } from '../suno/sunoNoahXmlDecode'
import type { LoggedNoahParseRejection } from './noahParseRejection'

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
      rejections: LoggedNoahParseRejection[]
    }
  | { kind: 'capture_only'; rejections: LoggedNoahParseRejection[] }

/**
 * Project a stored action capture. Recognized HIMSA public-data documents use
 * the existing measure builders. Anything else, including a rejected XML
 * document, stays capture-only and keeps the rejection. This does not decode a Suno action.
 */
export function projectNoahEsStoredAction(stored: unknown): NoahEsProjectedAction {
  const adapted = adaptNoahEsStoredAction(stored)
  if (adapted == null) return { kind: 'capture_only', rejections: [] }
  const { clinical, rejections } = adapted
  if (clinical == null) return { kind: 'capture_only', rejections }
  const measure = buildMeasureCaptureFromClinicalAction(clinical)
  if (measure == null) return { kind: 'capture_only', rejections }
  const route = routeNoahClinicalDataType(
    { dataType: clinical.dataType, typeOfData: clinical.typeOfData },
    clinical.actionDescription,
    clinical.normalized,
  )
  if (route.target !== 'measure') return { kind: 'capture_only', rejections }
  return { kind: 'measure', clinical, measure, rejections }
}

export function adaptNoahEsStoredAction(stored: unknown): {
  clinical: NoahClinicalAction | null
  rejections: LoggedNoahParseRejection[]
} | null {
  if (stored == null || typeof stored !== 'object' || Array.isArray(stored)) return null
  const record = stored as Record<string, unknown>
  const actionId = stringField(record, 'actionId', 'ActionId')
  if (actionId == null) return null
  const decoded = publicDataNormalized(record)
  const normalized = decoded.document
  const rejections = decoded.rejections
  if (normalized == null) return { clinical: null, rejections }
  const root = Object.keys(normalized).find((key) => RECOGNIZED_ROOTS.has(key))
  if (root == null) return { clinical: null, rejections }
  const dataType = numberField(record, 'dataTypeCode', 'DataTypeCode')
  const actionDateRaw = stringField(record, 'actionDate', 'ActionDate')
  const actionDate = actionDateRaw != null ? parseNoahEsTimestamp(actionDateRaw) : null
  return {
    rejections,
    clinical: {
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

function publicDataNormalized(record: Record<string, unknown>): {
  document: Record<string, unknown> | null
  rejections: LoggedNoahParseRejection[]
} {
  const empty = { document: null, rejections: [] as LoggedNoahParseRejection[] }
  const data = record.data ?? record.Data
  if (data == null || typeof data !== 'object' || Array.isArray(data)) return empty
  const legacy =
    (data as Record<string, unknown>).legacyData ?? (data as Record<string, unknown>).LegacyData
  if (legacy == null || typeof legacy !== 'object' || Array.isArray(legacy)) return empty
  const encoded =
    (legacy as Record<string, unknown>).base64EncodedData ??
    (legacy as Record<string, unknown>).Base64EncodedData
  if (typeof encoded !== 'string' || encoded.length === 0) return empty
  const decoded = decodeBase64Utf8(encoded)
  if (isNoahParseRejection(decoded)) return { document: null, rejections: [decoded] }
  const parsed = parseNoahXmlToJson(decoded.xml)
  if (!isParsedNoahXml(parsed)) return { document: null, rejections: [parsed] }
  return { document: parsed.document, rejections: [] }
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
