import {
  noahEsDataTypeLabel,
  type NoahClinicalReviewAction,
  type NoahEsPublicValue,
} from '@quiver/types'
import { isNoahParseRejection, type NoahParseRejection } from '@quiver/types'
import { NOAH_ES_DISPLAY_PARSE_CAP_BYTES } from './noahEsLimits'
import { decodeBase64Utf8, isParsedNoahXml, parseNoahXmlToJson } from '../suno/sunoNoahXmlDecode'
import { parseNoahEsTimestamp } from './noahEsActionProject'

const MAX_DEPTH = 8
const MAX_LEAVES = 500
const MAX_BYTES = 32 * 1024
const LONG_BASE64 = /^[A-Za-z0-9+/=]+$/

type StripState = { strippedPrivate: boolean }

/**
 * Fewest bytes a base64 string of this many characters can decode to. Padding
 * takes at most two. A string below a cap by this measure is never refused
 * early, and one above it is over the cap whatever its padding.
 */
export function minDecodedBytesFromBase64Chars(chars: number): number {
  return Math.max(0, Math.floor((chars * 3) / 4) - 2)
}

/**
 * Cert display for one stored action. Decodes the public legacy XML only.
 * Private blobs and manufacturer envelopes stay out of the document.
 */
export function buildNoahEsActionDisplay(input: {
  captureSlug: string
  rawPayload: unknown
  sessionId: string | null
  dataType: number | null
  omittedField: boolean
  parseRejections?: NoahParseRejection[]
  /** Shared across one review-detail request. Absent in unit calls, which parse one action. */
  reviewBudget?: { remainingBytes: number }
  /**
   * The caller did not load `rawPayload` because the action was already over a
   * cap or the request budget by the size the database measured. `encodedChars`
   * is the length of the encoded public XML, or null when the payload has none.
   */
  unloaded?: { encodedChars: number | null; description: string | null; actionDate: string | null }
}): NoahClinicalReviewAction {
  const record = isRecord(input.rawPayload) ? input.rawPayload : null
  const dataType = readDataType(record) ?? input.dataType
  const description =
    record != null
      ? stringField(record, 'description', 'Description')
      : (input.unloaded?.description ?? null)
  const actionDateRaw =
    record != null
      ? stringField(record, 'actionDate', 'ActionDate')
      : (input.unloaded?.actionDate ?? null)
  const actionDate = actionDateRaw != null ? parseNoahEsTimestamp(actionDateRaw) : null
  const base = {
    captureSlug: input.captureSlug,
    dataType,
    label: noahEsDataTypeLabel(dataType, description),
    actionDate: actionDate != null ? actionDate.toISOString() : null,
    sessionId: input.sessionId,
    ...(input.omittedField ? { omittedField: true } : {}),
    ...(input.parseRejections != null && input.parseRejections.length > 0
      ? { parseRejections: input.parseRejections }
      : {}),
  }
  const encoded = record != null ? legacyXml(record) : null
  const storedSkip = (input.parseRejections ?? []).some(
    (rejection) => rejection.reason === 'over_parse_cap' || rejection.reason === 'base64_over_cap',
  )
  if (storedSkip) {
    return { ...base, presentation: 'stub', stubReason: 'unparsed' }
  }
  const encodedChars = encoded != null ? encoded.length : (input.unloaded?.encodedChars ?? null)
  if (encodedChars != null) {
    // Size checks on the encoded length come first, so an over-cap action is
    // never base64-decoded and does not spend the request budget.
    const floorBytes = minDecodedBytesFromBase64Chars(encodedChars)
    if (floorBytes > NOAH_ES_DISPLAY_PARSE_CAP_BYTES) {
      return stubWith(base, input.parseRejections, {
        status: 'parse_rejected',
        reason: 'over_display_cap',
        byteSize: floorBytes,
      })
    }
    const budget = input.reviewBudget
    if (budget != null && floorBytes > budget.remainingBytes) {
      return stubWith(base, input.parseRejections, {
        status: 'parse_rejected',
        reason: 'over_review_budget',
        byteSize: floorBytes,
      })
    }
  }
  if (encoded == null) {
    return {
      ...base,
      presentation: 'stub',
      stubReason: hasPrivateSlot(record) ? 'private' : 'unparsed',
    }
  }
  const decoded = decodeBase64Utf8(encoded)
  if (isNoahParseRejection(decoded)) {
    return stubWith(base, input.parseRejections, decoded)
  }
  const bytes = Buffer.byteLength(decoded.xml, 'utf8')
  if (bytes > NOAH_ES_DISPLAY_PARSE_CAP_BYTES) {
    return stubWith(base, input.parseRejections, {
      status: 'parse_rejected',
      reason: 'over_display_cap',
      byteSize: bytes,
    })
  }
  const reviewBudget = input.reviewBudget
  if (reviewBudget != null && bytes > reviewBudget.remainingBytes) {
    return stubWith(base, input.parseRejections, {
      status: 'parse_rejected',
      reason: 'over_review_budget',
      byteSize: bytes,
    })
  }
  if (reviewBudget != null) reviewBudget.remainingBytes -= bytes
  const parsed = parseNoahXmlToJson(decoded.xml, {
    capBytes: NOAH_ES_DISPLAY_PARSE_CAP_BYTES,
    overReason: 'over_display_cap',
  })
  if (!isParsedNoahXml(parsed)) {
    return stubWith(base, input.parseRejections, parsed)
  }
  const stripped = stripPrivate({ strippedPrivate: false }, parsed.document)
  if (!hasContent(stripped.value)) {
    return {
      ...base,
      presentation: 'stub',
      stubReason: stripped.strippedPrivate ? 'private' : 'unparsed',
    }
  }
  const budget = { leaves: 0, bytes: 0, shortened: false }
  const capped = capTree(stripped.value, 1, budget)
  if (!hasContent(capped)) {
    return { ...base, presentation: 'public', shortened: true, publicDocument: {} }
  }
  return {
    ...base,
    presentation: 'public',
    ...(budget.shortened ? { shortened: true } : {}),
    publicDocument: capped as NoahEsPublicValue,
  }
}

function stubWith(
  base: Omit<NoahClinicalReviewAction, 'presentation' | 'stubReason' | 'publicDocument'>,
  stored: NoahParseRejection[] | undefined,
  rejection: NoahParseRejection,
): NoahClinicalReviewAction {
  const parseRejections = mergeShown(stored, rejection)
  return {
    ...base,
    ...(parseRejections.length > 0 ? { parseRejections } : {}),
    presentation: 'stub',
    stubReason: 'unparsed',
  }
}

function mergeShown(
  stored: NoahParseRejection[] | undefined,
  rejection: NoahParseRejection,
): NoahParseRejection[] {
  const current = stored ?? []
  const seen = current.some(
    (row) => row.reason === rejection.reason && row.byteSize === rejection.byteSize,
  )
  if (seen) return current
  return [
    ...current,
    { status: 'parse_rejected', reason: rejection.reason, byteSize: rejection.byteSize },
  ]
}

function legacyXml(record: Record<string, unknown>): string | null {
  const data = record.data ?? record.Data
  if (!isRecord(data)) return null
  const legacy = data.legacyData ?? data.LegacyData
  if (!isRecord(legacy)) return null
  const encoded = legacy.base64EncodedData ?? legacy.Base64EncodedData
  return typeof encoded === 'string' && encoded.length > 0 ? encoded : null
}

function hasPrivateSlot(record: Record<string, unknown> | null): boolean {
  if (record == null) return false
  return (
    typeof record.privateBlob === 'string' ||
    typeof record.PrivateBlob === 'string' ||
    record.privateBlob != null ||
    record.PrivateBlob != null
  )
}

function stripPrivate(
  state: StripState,
  value: unknown,
): { value: unknown; strippedPrivate: boolean } {
  const next = stripValue(state, value)
  return { value: next, strippedPrivate: state.strippedPrivate }
}

function stripValue(state: StripState, value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripValue(state, item)).filter((item) => item !== undefined)
  }
  if (!isRecord(value)) {
    if (typeof value === 'string' && isLongBase64(value)) {
      state.strippedPrivate = true
      return undefined
    }
    return value
  }
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    if (isPrivateKey(key)) {
      state.strippedPrivate = true
      continue
    }
    const stripped = stripValue(state, child)
    if (stripped !== undefined) out[key] = stripped
  }
  return out
}

function isPrivateKey(key: string): boolean {
  const lower = key.toLowerCase()
  return lower.includes('private') || lower === 'ssnumber' || lower === 'photo'
}

function isLongBase64(value: string): boolean {
  return value.length >= 64 && LONG_BASE64.test(value)
}

function capTree(
  value: unknown,
  depth: number,
  budget: { leaves: number; bytes: number; shortened: boolean },
): unknown {
  if (budget.shortened) return undefined
  if (
    value == null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return takeLeaf(value, budget)
  }
  if (depth > MAX_DEPTH) {
    budget.shortened = true
    return undefined
  }
  if (Array.isArray(value)) {
    const out: unknown[] = []
    for (const item of value) {
      if (budget.shortened) break
      const child = capTree(item, depth + 1, budget)
      if (child !== undefined) out.push(child)
    }
    return out
  }
  if (!isRecord(value)) return undefined
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    if (budget.shortened) break
    const capped = capTree(child, depth + 1, budget)
    if (capped !== undefined) out[key] = capped
  }
  return out
}

function takeLeaf(
  value: unknown,
  budget: { leaves: number; bytes: number; shortened: boolean },
): unknown {
  const encoded = JSON.stringify(value) ?? 'null'
  if (budget.leaves + 1 > MAX_LEAVES || budget.bytes + encoded.length > MAX_BYTES) {
    budget.shortened = true
    return undefined
  }
  budget.leaves += 1
  budget.bytes += encoded.length
  return value
}

function hasContent(value: unknown): boolean {
  if (value == null) return false
  if (typeof value === 'string') return value.length > 0
  if (typeof value === 'number' || typeof value === 'boolean') return true
  if (Array.isArray(value)) return value.some((item) => hasContent(item))
  if (isRecord(value)) return Object.values(value).some((item) => hasContent(item))
  return false
}

function readDataType(record: Record<string, unknown> | null): number | null {
  if (record == null) return null
  for (const key of ['dataTypeCode', 'DataTypeCode']) {
    const value = record[key]
    if (typeof value === 'number' && Number.isInteger(value)) return value
    if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value)
  }
  return null
}

function stringField(record: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  }
  return null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}
