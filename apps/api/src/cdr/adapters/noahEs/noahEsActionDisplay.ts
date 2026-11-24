import {
  noahEsDataTypeLabel,
  type NoahActionTreeResponse,
  type NoahClinicalReviewAction,
} from '@quiver/types'
import { isNoahParseRejection, type NoahParseRejection } from '@quiver/types'
import { NOAH_ES_DISPLAY_PARSE_CAP_BYTES } from './noahEsLimits'
import { decodeBase64Utf8, isParsedNoahXml, parseNoahXmlToJson } from '../suno/sunoNoahXmlDecode'
import { parseNoahEsTimestamp } from './noahEsActionProject'
import {
  buildNoahRecordForest,
  decodeNoahRecordCursor,
  expandNoahRecordForest,
  outlineNoahRecord,
  type NoahRecordForestNode,
} from './noahRecordTree'

export { MAX_BYTES, MAX_DEPTH, MAX_LEAVES } from './noahEsLimits'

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
export function buildNoahEsActionDisplay(
  input: NoahEsActionDisplayInput,
): NoahClinicalReviewAction {
  return displayAction(input).action
}

/**
 * The same display, plus the record forest it parsed, so a caller that needs
 * the forest does not decode and parse the payload a second time. `forest`
 * is null whenever the display did not parse public XML.
 */
export function buildNoahEsActionDisplayWithForest(input: NoahEsActionDisplayInput): {
  action: NoahClinicalReviewAction
  forest: NoahRecordForestNode[] | null
} {
  return displayAction(input)
}

export type NoahEsActionDisplayInput = {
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
}

function displayAction(input: NoahEsActionDisplayInput): {
  action: NoahClinicalReviewAction
  forest: NoahRecordForestNode[] | null
} {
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
    return { action: { ...base, presentation: 'stub', stubReason: 'unparsed' }, forest: null }
  }
  const encodedChars = encoded != null ? encoded.length : (input.unloaded?.encodedChars ?? null)
  if (encodedChars != null) {
    // Size checks on the encoded length come first, so an over-cap action is
    // never base64-decoded and does not spend the request budget.
    const floorBytes = minDecodedBytesFromBase64Chars(encodedChars)
    if (floorBytes > NOAH_ES_DISPLAY_PARSE_CAP_BYTES) {
      return {
        action: stubWith(base, input.parseRejections, {
          status: 'parse_rejected',
          reason: 'over_display_cap',
          byteSize: floorBytes,
        }),
        forest: null,
      }
    }
    const budget = input.reviewBudget
    if (budget != null && floorBytes > budget.remainingBytes) {
      return {
        action: {
          ...stubWith(base, input.parseRejections, {
            status: 'parse_rejected',
            reason: 'over_review_budget',
            byteSize: floorBytes,
          }),
          expandable: true,
        },
        forest: null,
      }
    }
  }
  if (encoded == null) {
    if (hasPrivateSlot(record)) {
      return {
        action: { ...base, presentation: 'public', outline: outlineNoahRecord([], true) },
        forest: null,
      }
    }
    return { action: { ...base, presentation: 'stub', stubReason: 'unparsed' }, forest: null }
  }
  const decoded = decodeBase64Utf8(encoded)
  if (isNoahParseRejection(decoded)) {
    return { action: stubWith(base, input.parseRejections, decoded), forest: null }
  }
  const bytes = Buffer.byteLength(decoded.xml, 'utf8')
  if (bytes > NOAH_ES_DISPLAY_PARSE_CAP_BYTES) {
    return {
      action: stubWith(base, input.parseRejections, {
        status: 'parse_rejected',
        reason: 'over_display_cap',
        byteSize: bytes,
      }),
      forest: null,
    }
  }
  const reviewBudget = input.reviewBudget
  if (reviewBudget != null && bytes > reviewBudget.remainingBytes) {
    return {
      action: {
        ...stubWith(base, input.parseRejections, {
          status: 'parse_rejected',
          reason: 'over_review_budget',
          byteSize: bytes,
        }),
        expandable: true,
      },
      forest: null,
    }
  }
  if (reviewBudget != null) reviewBudget.remainingBytes -= bytes
  const parsed = parseNoahXmlToJson(decoded.xml, {
    capBytes: NOAH_ES_DISPLAY_PARSE_CAP_BYTES,
    overReason: 'over_display_cap',
  })
  if (!isParsedNoahXml(parsed)) {
    return { action: stubWith(base, input.parseRejections, parsed), forest: null }
  }
  const forest = buildNoahRecordForest(parsed.document)
  const outline = outlineNoahRecord(forest, hasPrivateSlot(record))
  if (outline.length === 0) {
    return { action: { ...base, presentation: 'stub', stubReason: 'unparsed' }, forest }
  }
  return { action: { ...base, presentation: 'public', outline }, forest }
}

export function expandNoahRecordTree(
  input: Parameters<typeof buildNoahEsActionDisplay>[0] & { cursor?: string | null },
): { ok: false } | { ok: true; body: NoahActionTreeResponse } {
  const cursor =
    input.cursor == null || input.cursor.length === 0 ? null : decodeNoahRecordCursor(input.cursor)
  if (input.cursor != null && input.cursor.length > 0 && cursor == null) return { ok: false }
  const shown = buildNoahEsActionDisplay({ ...input, reviewBudget: undefined })
  if (shown.presentation === 'stub') {
    return {
      ok: true,
      body: {
        captureSlug: shown.captureSlug,
        presentation: 'stub',
        stubReason: 'unparsed',
        ...(shown.parseRejections != null ? { parseRejections: shown.parseRejections } : {}),
        nodes: [],
      },
    }
  }
  const record = isRecord(input.rawPayload) ? input.rawPayload : null
  const encoded = record != null ? legacyXml(record) : null
  if (encoded == null) {
    return {
      ok: true,
      body: {
        captureSlug: input.captureSlug,
        presentation: 'public',
        nodes: shown.outline ?? [],
      },
    }
  }
  const decoded = decodeBase64Utf8(encoded)
  if (isNoahParseRejection(decoded)) {
    return {
      ok: true,
      body: {
        captureSlug: input.captureSlug,
        presentation: 'stub',
        stubReason: 'unparsed',
        nodes: [],
      },
    }
  }
  const parsed = parseNoahXmlToJson(decoded.xml, {
    capBytes: NOAH_ES_DISPLAY_PARSE_CAP_BYTES,
    overReason: 'over_display_cap',
  })
  if (!isParsedNoahXml(parsed)) {
    return {
      ok: true,
      body: {
        captureSlug: input.captureSlug,
        presentation: 'stub',
        stubReason: 'unparsed',
        nodes: [],
      },
    }
  }
  const page = expandNoahRecordForest(buildNoahRecordForest(parsed.document), cursor)
  const isRootExpand = cursor == null || (cursor.i.length === 0 && cursor.from === 0)
  const nodes =
    isRootExpand && hasPrivateSlot(record)
      ? [{ label: 'Encrypted', encrypted: true, expandable: false }, ...page.nodes]
      : page.nodes
  return {
    ok: true,
    body: {
      captureSlug: input.captureSlug,
      presentation: 'public',
      nodes,
      ...(page.continuationCursor != null ? { continuationCursor: page.continuationCursor } : {}),
      ...(page.cutoff != null ? { cutoff: page.cutoff } : {}),
    },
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

export function legacyXml(record: Record<string, unknown>): string | null {
  const data = record.data ?? record.Data
  if (!isRecord(data)) return null
  const legacy = data.legacyData ?? data.LegacyData
  if (!isRecord(legacy)) return null
  const encoded = legacy.base64EncodedData ?? legacy.Base64EncodedData
  return typeof encoded === 'string' && encoded.length > 0 ? encoded : null
}

export function hasPrivateSlot(record: Record<string, unknown> | null): boolean {
  if (record == null) return false
  return (
    typeof record.privateBlob === 'string' ||
    typeof record.PrivateBlob === 'string' ||
    record.privateBlob != null ||
    record.PrivateBlob != null
  )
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
