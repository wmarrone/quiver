import type { NoahDecodeSource } from './sunoNoahXmlDecode'
import {
  decodeSunoNoahAction,
  extractNoahCanonicalActionId,
  extractSunoNoahActionDate,
  extractSunoNoahDataType,
  isParsedNoahXml,
  parseNoahXmlToJson,
} from './sunoNoahXmlDecode'
import type { LoggedNoahParseRejection } from '../noahEs/noahParseRejection'
import {
  buildSunoNoahSessionMeta,
  extractNoahSessionPatientGuid,
} from './sunoNoahActionSlimCapture'
import { mapExportTypeOfData, detectXmlRootKey } from './noahExportTypeMap'
import {
  buildNoahKbExportStableActionKey,
  noahKbExportMeasureEhrId,
} from './noahKbExportHashRecipe'
import { parseNoahKbExportActionDate } from './noahKbExportParser'
import { isRecord } from './guards'

function parsedPublicXml(xml: string): {
  document: Record<string, unknown> | null
  rejection: LoggedNoahParseRejection | null
} {
  const parsed = parseNoahXmlToJson(xml)
  if (isParsedNoahXml(parsed)) return { document: parsed.document, rejection: null }
  return { document: null, rejection: parsed }
}
import type { NoahKbExportActionBlock } from './noahKbExportParser'

export type NoahClinicalActionSource = 'suno_api' | 'noah_kb_export' | 'noah_es_api'

/** Source-agnostic Noah clinical action for projection and upsert. */
export type NoahClinicalAction = {
  source: NoahClinicalActionSource
  /** Canonical measure/device ehr id (Noah action_id UUID, noah-kb:{hash}, or legacy Suno row id). */
  canonicalEhrId: string
  dataType: number | null
  typeOfData: string | null
  actionDescription: string | null
  actionDate: Date | null
  sessionDate: string | null
  noahPatientGuid: string | null
  /** Suno list row id — audit only. */
  sunoRowId: string | null
  /** Noah ES action GUID when present (Suno API). */
  actionId: string | null
  normalized: Record<string, unknown> | null
  sourceUsed: NoahDecodeSource
  /** Raw Suno action JSON — needed for privateBlob AUDG enrichment. */
  rawSunoAction?: unknown
  /** Parse and decode rejections for this action. Empty when nothing was rejected. */
  rejections?: LoggedNoahParseRejection[]
  /** Slim-capture fields for hashing and storage. */
  captureFields: {
    id: string | number | null
    action_id: string | number | null
    action_date: string | null
    data_type: number | null
    data_type_display: string | null
    session_id: string | number | null
    patient_id: string | number | null
  }
}

export function adaptSunoNoahAction(
  action: unknown,
  session: unknown,
  listPatientEhrId: string,
  decodeTimeoutMs?: number,
): NoahClinicalAction | null {
  if (!isRecord(action)) return null

  const canonicalEhrId = extractNoahCanonicalActionId(action)
  if (canonicalEhrId == null) return null

  const dataType = extractSunoNoahDataType(action)
  const sessionMeta = buildSunoNoahSessionMeta(session, listPatientEhrId)
  const decoded = decodeSunoNoahAction(action, {
    timeoutMs: decodeTimeoutMs,
  })
  const { normalized, sourceUsed } = decoded

  const actionIdRaw = action.action_id
  const actionId =
    typeof actionIdRaw === 'string' && actionIdRaw.trim().length > 0 ? actionIdRaw.trim() : null

  const sunoRowId =
    typeof action.id === 'number' || typeof action.id === 'string' ? String(action.id) : null

  const noahGuid = extractNoahSessionPatientGuid(session)

  return {
    source: 'suno_api',
    canonicalEhrId,
    dataType,
    typeOfData: typeof action.data_type_display === 'string' ? action.data_type_display : null,
    actionDescription:
      typeof action.action_description === 'string' ? action.action_description : null,
    actionDate: extractSunoNoahActionDate(action),
    sessionDate: sessionMeta.session_date,
    noahPatientGuid: noahGuid,
    sunoRowId,
    actionId,
    normalized,
    sourceUsed,
    rawSunoAction: action,
    rejections: decoded.rejections,
    captureFields: {
      id: (action.id ?? null) as string | number | null,
      action_id: (action.action_id ?? null) as string | number | null,
      action_date: typeof action.action_date === 'string' ? action.action_date : null,
      data_type: dataType,
      data_type_display:
        typeof action.data_type_display === 'string' ? action.data_type_display : null,
      session_id: sessionMeta.session_id,
      patient_id: sessionMeta.patient_id,
    },
  }
}

export function adaptNoahKbExportAction(
  action: NoahKbExportActionBlock,
  noahPatientGuid: string,
  practiceTimezone?: string | null,
): NoahClinicalAction | null {
  const parsedPublic =
    action.publicDataXml != null && action.publicDataXml.trim().length > 0
      ? parsedPublicXml(action.publicDataXml)
      : { document: null, rejection: null }
  const normalized = action.publicDataParsed ?? parsedPublic.document
  const rejections = parsedPublic.rejection != null ? [parsedPublic.rejection] : []

  const xmlRoot = detectXmlRootKey(normalized)
  const mapped = mapExportTypeOfData(action.typeOfData, xmlRoot)
  if (mapped == null) return null

  const stableKey = buildNoahKbExportStableActionKey({
    noahPatientGuid,
    actionDate: action.actionDate ?? '',
    typeOfData: action.typeOfData,
    description: action.description,
    normalized,
  })

  const actionDate = parseNoahKbExportActionDate(action.actionDate, practiceTimezone)

  return {
    source: 'noah_kb_export',
    canonicalEhrId: noahKbExportMeasureEhrId(stableKey),
    dataType: mapped.dataType,
    typeOfData: action.typeOfData,
    actionDescription: action.description,
    actionDate,
    sessionDate: null,
    noahPatientGuid,
    sunoRowId: null,
    actionId: null,
    normalized,
    sourceUsed: normalized != null ? 'noah_kb_export' : 'metadata_only',
    rejections,
    captureFields: {
      id: null,
      action_id: null,
      action_date: action.actionDate,
      data_type: mapped.dataType,
      data_type_display: action.typeOfData,
      session_id: null,
      patient_id: noahPatientGuid,
    },
  }
}
