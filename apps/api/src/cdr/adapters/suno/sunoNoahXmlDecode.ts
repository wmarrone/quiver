import { XMLParser } from 'fast-xml-parser'
import { isNoahParseRejection } from '@quiver/types'
import { NOAH_ES_BASE64_CAP_CHARS, NOAH_ES_PARSE_CAP_BYTES } from '../noahEs/noahEsLimits'
import type { NoahParseRejectionReason } from '@quiver/types'
import { loggedParseRejection, type LoggedNoahParseRejection } from '../noahEs/noahParseRejection'
import { decodePrivateBlobBase64, mergeNoahNormalized } from './sunoNoahBlobDecode'
import { isRecord } from './guards'

export type NoahDecodeSourcePart = 'decoded_detail_data' | 'legacy_b64' | 'private_blob'

export type NoahDecodeSource = NoahDecodeSourcePart | 'metadata_only' | string

export type NoahDecodeResult = {
  normalized: Record<string, unknown> | null
  sourceUsed: NoahDecodeSource
  /** Present when multiple payload sources were merged. */
  sources?: NoahDecodeSourcePart[]
  rejections: LoggedNoahParseRejection[]
}

export type NoahXmlParseResult =
  | { status: 'parsed'; document: Record<string, unknown> }
  | LoggedNoahParseRejection

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  trimValues: true,
  processEntities: false,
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
      'RealEarInsertionResponse',
      'SpeechDiscriminationAudiogram',
      'SpeechReceptionThresholdAudiogram',
      'UncomfortableLevel',
      'MostComfortableLevel',
      'SpeechMostComfortableLevel',
      'SpeechMostComfortablePoint',
      'SpeechMostComfortablePoints',
      'SpeechUncomfortableLevel',
      'SpeechUncomfortablePoint',
      'SpeechUncomfortablePoints',
      'SpeechDiscriminationPoints',
      'SpeechReceptionPoints',
      'AdditionalMasking',
      'WeberPoint',
      'WeberPoints',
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

export function decodeBase64Utf8(value: string): { xml: string } | LoggedNoahParseRejection {
  if (value.length > NOAH_ES_BASE64_CAP_CHARS) {
    return loggedParseRejection('base64_over_cap', value.length, value)
  }
  return { xml: Buffer.from(value, 'base64').toString('utf8') }
}

export function parseNoahXmlToJson(
  xml: string,
  options?: { capBytes?: number; overReason?: NoahParseRejectionReason },
): NoahXmlParseResult {
  const capBytes = options?.capBytes ?? NOAH_ES_PARSE_CAP_BYTES
  const overReason = options?.overReason ?? 'over_parse_cap'
  const bytes = Buffer.byteLength(xml, 'utf8')
  if (bytes > capBytes) {
    return loggedParseRejection(overReason, bytes, xml)
  }
  if (/<!doctype/i.test(xml)) return loggedParseRejection('doctype', bytes, xml)
  try {
    const parsed = xmlParser.parse(xml)
    if (isRecord(parsed)) return { status: 'parsed', document: parsed }
    return loggedParseRejection('malformed', bytes, xml)
  } catch {
    return loggedParseRejection('malformed', bytes, xml)
  }
}

function isLoggedRejection(value: unknown): value is LoggedNoahParseRejection {
  return (
    isNoahParseRejection(value) &&
    'payloadSha256' in value &&
    typeof value.payloadSha256 === 'string'
  )
}

export function isParsedNoahXml(
  result: NoahXmlParseResult,
): result is { status: 'parsed'; document: Record<string, unknown> } {
  return result.status === 'parsed'
}

export function extractInnerDataFromPrivateBlob(
  parsed: Record<string, unknown>,
): Record<string, unknown> | LoggedNoahParseRejection {
  const wrapper =
    parsed.ArrayOfAction ?? parsed.arrayOfAction ?? (isRecord(parsed.Action) ? parsed : null)
  if (!isRecord(wrapper)) return parsed

  const actions = asArray(wrapper.Action ?? wrapper.action)
  for (const action of actions) {
    if (!isRecord(action)) continue
    const data = action.Data ?? action.data
    if (typeof data === 'string' && data.length > 0) {
      const decoded = decodeBase64Utf8(data)
      if (isNoahParseRejection(decoded)) return decoded
      const inner = parseNoahXmlToJson(decoded.xml)
      if (isParsedNoahXml(inner)) return inner.document
      return inner
    }
    if (isRecord(data)) return data
  }
  return parsed
}

function privateBlobText(
  action: Record<string, unknown>,
  detailData: Record<string, unknown> | null,
): string {
  if (typeof detailData?.privateBlob === 'string' && detailData.privateBlob.length > 0) {
    return detailData.privateBlob
  }
  return typeof action.privateBlob === 'string' ? action.privateBlob : ''
}

function skippedDecodePayload(
  action: Record<string, unknown>,
  detailData: Record<string, unknown> | null,
  which: 'all' | 'blob',
): string {
  const parts: string[] = []
  if (which === 'all') {
    const encoded = isRecord(detailData?.data) ? detailData.data.legacyData : null
    const legacyEncoded =
      isRecord(encoded) && typeof encoded.base64EncodedData === 'string'
        ? encoded.base64EncodedData
        : ''
    if (legacyEncoded.length > 0) parts.push(legacyEncoded)
  }
  const blob = privateBlobText(action, detailData)
  if (blob.length > 0) parts.push(blob)
  return parts.join('\n')
}

function noteDecodeTimeout(
  rejections: LoggedNoahParseRejection[],
  action: Record<string, unknown>,
  detailData: Record<string, unknown> | null,
  which: 'all' | 'blob',
): void {
  const skipped = skippedDecodePayload(action, detailData, which)
  if (skipped.length === 0) return
  rejections.push(loggedParseRejection('decode_timeout', Buffer.byteLength(skipped), skipped))
}

function hasNormalizedContent(value: Record<string, unknown> | null): boolean {
  if (value == null) return false
  return Object.keys(value).length > 0
}

function formatMergedSource(sources: NoahDecodeSourcePart[]): NoahDecodeSource {
  if (sources.length === 0) return 'metadata_only'
  if (sources.length === 1) return sources[0]!
  return sources.join('+')
}

export function decodeLegacyB64FromDetailData(
  detailData: Record<string, unknown> | null,
): Record<string, unknown> | LoggedNoahParseRejection | null {
  if (detailData == null) return null
  const legacyB64 = isRecord(detailData.data)
    ? (detailData.data as Record<string, unknown>).legacyData
    : null
  const legacyEncoded =
    isRecord(legacyB64) && typeof legacyB64.base64EncodedData === 'string'
      ? legacyB64.base64EncodedData
      : null
  if (legacyEncoded == null || legacyEncoded.length === 0) return null
  const decoded = decodeBase64Utf8(legacyEncoded)
  if (isNoahParseRejection(decoded)) return decoded
  const parsed = parseNoahXmlToJson(decoded.xml)
  if (!isParsedNoahXml(parsed)) return parsed
  return hasNormalizedContent(parsed.document) ? parsed.document : null
}

export function decodePrivateBlobString(privateBlob: string): {
  document: Record<string, unknown> | null
  rejections: LoggedNoahParseRejection[]
} {
  if (privateBlob.length === 0) return { document: null, rejections: [] }
  const payload = decodePrivateBlobBase64(privateBlob)
  if (payload.status === 'parse_rejected') return { document: null, rejections: [payload] }
  if (payload.status !== 'decoded' || payload.xml.length === 0) {
    return { document: null, rejections: [] }
  }
  const parsed = parseNoahXmlToJson(payload.xml)
  if (!isParsedNoahXml(parsed)) return { document: null, rejections: [parsed] }
  const inner = extractInnerDataFromPrivateBlob(parsed.document)
  if (isLoggedRejection(inner)) return { document: null, rejections: [inner] }
  return {
    document: hasNormalizedContent(inner) ? inner : null,
    rejections: [],
  }
}

export function decodeSunoNoahAction(
  action: unknown,
  options?: { timeoutMs?: number },
): NoahDecodeResult {
  const timeoutMs = options?.timeoutMs ?? 5000
  const started = Date.now()

  const checkTimeout = (): boolean => Date.now() - started > timeoutMs

  const rejections: LoggedNoahParseRejection[] = []
  if (!isRecord(action)) {
    return { normalized: null, sourceUsed: 'metadata_only', rejections }
  }

  const parts: Array<{ source: NoahDecodeSourcePart; data: Record<string, unknown> }> = []

  const decoded = action.decoded_detail_data
  if (isRecord(decoded) && hasNormalizedContent(decoded)) {
    parts.push({ source: 'decoded_detail_data', data: decoded })
  }

  const detailData = isRecord(action.detail_data) ? action.detail_data : null

  if (checkTimeout()) {
    noteDecodeTimeout(rejections, action, detailData, 'all')
    return { normalized: null, sourceUsed: 'metadata_only', rejections }
  }

  const legacyParsed = decodeLegacyB64FromDetailData(detailData)
  if (isLoggedRejection(legacyParsed)) rejections.push(legacyParsed)
  else if (legacyParsed != null) {
    parts.push({ source: 'legacy_b64', data: legacyParsed })
  }

  if (checkTimeout()) {
    noteDecodeTimeout(rejections, action, detailData, 'blob')
    const partial = mergeNoahNormalized(parts)
    if (partial != null) {
      const sources = parts.map((p) => p.source)
      return {
        normalized: partial,
        sourceUsed: formatMergedSource(sources),
        sources,
        rejections,
      }
    }
    return { normalized: null, sourceUsed: 'metadata_only', rejections }
  }

  const privateBlob =
    typeof detailData?.privateBlob === 'string'
      ? detailData.privateBlob
      : typeof action.privateBlob === 'string'
        ? action.privateBlob
        : null

  if (privateBlob != null && privateBlob.length > 0) {
    const privateParsed = decodePrivateBlobString(privateBlob)
    rejections.push(...privateParsed.rejections)
    if (privateParsed.document != null) {
      parts.push({ source: 'private_blob', data: privateParsed.document })
    }
  }

  const merged = mergeNoahNormalized(parts)
  if (merged != null) {
    const sources = parts.map((p) => p.source)
    return {
      normalized: merged,
      sourceUsed: formatMergedSource(sources),
      sources,
      rejections,
    }
  }

  return { normalized: null, sourceUsed: 'metadata_only', rejections }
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
  return decodePrivateBlobString(privateBlob).document
}

export function extractSunoNoahActionId(action: unknown): string | null {
  if (!isRecord(action)) return null
  const id = action.id
  if (typeof id === 'number' && Number.isFinite(id)) return String(id)
  if (typeof id === 'string' && id.trim().length > 0) return id.trim()
  return null
}

/** Prefer Noah ES action_id UUID; fall back to Suno row id when action_id absent. */
export function extractNoahCanonicalActionId(action: unknown): string | null {
  if (!isRecord(action)) return null
  const actionId = action.action_id
  if (typeof actionId === 'string' && actionId.trim().length > 0 && actionId.includes('-')) {
    return actionId.trim()
  }
  return extractSunoNoahActionId(action)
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
