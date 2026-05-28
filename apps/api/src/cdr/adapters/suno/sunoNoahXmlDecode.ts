import { XMLParser } from 'fast-xml-parser'
import { isRecord } from './guards'

export type NoahDecodeSource =
  | 'decoded_detail_data'
  | 'legacy_b64'
  | 'private_blob'
  | 'metadata_only'

export type NoahDecodeResult = {
  normalized: Record<string, unknown> | null
  sourceUsed: NoahDecodeSource
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  trimValues: true,
  isArray: (_name, jpath) => {
    const arrayPaths = [
      'ToneThresholdAudiogram',
      'TonePoints',
      'TonePoint',
      'Target',
      'Targets',
      'Point',
      'RealEarAidedResponse',
      'RealEarUnaidedResponse',
      'RealEarOccludedResponse',
      'TympanogramTest',
      'Reflex',
      'List',
      'QuickSIN_Trace',
      'QuickSIN_Point',
      'PuretoneAudiometry_Trace',
      'PuretoneAudiometry_Point',
      'SpeechAudiometry_Trace',
    ]
    const path = typeof jpath === 'string' ? jpath : ''
    return arrayPaths.some((p) => path.endsWith(p))
  },
})

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value == null) return []
  return Array.isArray(value) ? value : [value]
}

function decodeBase64Utf8(value: string): string {
  return Buffer.from(value, 'base64').toString('utf8')
}

export function parseNoahXmlToJson(xml: string): Record<string, unknown> | null {
  try {
    const parsed = xmlParser.parse(xml)
    if (isRecord(parsed)) return parsed
    return null
  } catch {
    return null
  }
}

export function extractInnerDataFromPrivateBlob(
  parsed: Record<string, unknown>,
): Record<string, unknown> | null {
  const wrapper =
    parsed.ArrayOfAction ?? parsed.arrayOfAction ?? (isRecord(parsed.Action) ? parsed : null)
  if (!isRecord(wrapper)) return parsed

  const actions = asArray(wrapper.Action ?? wrapper.action)
  for (const action of actions) {
    if (!isRecord(action)) continue
    const data = action.Data ?? action.data
    if (typeof data === 'string' && data.length > 0) {
      const innerXml = decodeBase64Utf8(data)
      const inner = parseNoahXmlToJson(innerXml)
      if (inner != null) return inner
    }
    if (isRecord(data)) return data
  }
  return parsed
}

function hasNormalizedContent(value: Record<string, unknown> | null): boolean {
  if (value == null) return false
  return Object.keys(value).length > 0
}

export function decodeSunoNoahAction(
  action: unknown,
  options?: { timeoutMs?: number },
): NoahDecodeResult {
  const timeoutMs = options?.timeoutMs ?? 5000
  const started = Date.now()

  const checkTimeout = (): boolean => Date.now() - started > timeoutMs

  if (!isRecord(action)) {
    return { normalized: null, sourceUsed: 'metadata_only' }
  }

  const decoded = action.decoded_detail_data
  if (isRecord(decoded) && hasNormalizedContent(decoded)) {
    return { normalized: decoded, sourceUsed: 'decoded_detail_data' }
  }

  if (checkTimeout()) {
    return { normalized: null, sourceUsed: 'metadata_only' }
  }

  const detailData = isRecord(action.detail_data) ? action.detail_data : null
  const legacyB64 = isRecord(detailData?.data)
    ? (detailData!.data as Record<string, unknown>).legacyData
    : null
  const legacyEncoded =
    isRecord(legacyB64) && typeof legacyB64.base64EncodedData === 'string'
      ? legacyB64.base64EncodedData
      : null

  if (legacyEncoded != null && legacyEncoded.length > 0) {
    try {
      const xml = decodeBase64Utf8(legacyEncoded)
      const parsed = parseNoahXmlToJson(xml)
      if (parsed != null && hasNormalizedContent(parsed)) {
        return { normalized: parsed, sourceUsed: 'legacy_b64' }
      }
    } catch {
      // fall through
    }
  }

  if (checkTimeout()) {
    return { normalized: null, sourceUsed: 'metadata_only' }
  }

  const privateBlob =
    typeof detailData?.privateBlob === 'string'
      ? detailData.privateBlob
      : typeof action.privateBlob === 'string'
        ? action.privateBlob
        : null

  if (privateBlob != null && privateBlob.length > 0) {
    try {
      const xml = decodeBase64Utf8(privateBlob)
      const parsed = parseNoahXmlToJson(xml)
      if (parsed != null) {
        const inner = extractInnerDataFromPrivateBlob(parsed)
        if (inner != null && hasNormalizedContent(inner)) {
          return { normalized: inner, sourceUsed: 'private_blob' }
        }
      }
    } catch {
      // fall through
    }
  }

  return { normalized: null, sourceUsed: 'metadata_only' }
}

/** Decode `detail_data.privateBlob` only (ignores decoded_detail_data). */
export function decodePrivateBlobFromAction(action: unknown): Record<string, unknown> | null {
  if (!isRecord(action)) return null
  const detailData = isRecord(action.detail_data) ? action.detail_data : null
  const privateBlob =
    typeof detailData?.privateBlob === 'string'
      ? detailData.privateBlob
      : typeof action.privateBlob === 'string'
        ? action.privateBlob
        : null
  if (privateBlob == null || privateBlob.length === 0) return null
  try {
    const xml = decodeBase64Utf8(privateBlob)
    const parsed = parseNoahXmlToJson(xml)
    if (parsed == null) return null
    const inner = extractInnerDataFromPrivateBlob(parsed)
    return inner != null && hasNormalizedContent(inner) ? inner : null
  } catch {
    return null
  }
}

export function extractSunoNoahActionId(action: unknown): string | null {
  if (!isRecord(action)) return null
  const id = action.id
  if (typeof id === 'number' && Number.isFinite(id)) return String(id)
  if (typeof id === 'string' && id.trim().length > 0) return id.trim()
  return null
}

export function extractSunoNoahActionDate(action: unknown): Date | null {
  if (!isRecord(action)) return null
  const raw = action.action_date
  if (typeof raw !== 'string' || raw.length === 0) return null
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d
}

export function extractSunoNoahDataType(action: unknown): number | null {
  if (!isRecord(action)) return null
  const dt = action.data_type
  if (typeof dt === 'number' && Number.isFinite(dt)) return dt
  if (typeof dt === 'string') {
    const n = parseInt(dt, 10)
    return Number.isFinite(n) ? n : null
  }
  return null
}
