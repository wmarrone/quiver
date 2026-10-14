import { sunoFeedRequiredHeaders } from './suno/feedColumns.js'

/** Nightly Suno SFTP drop — kinds, prefixes, and header subsets for the splitter. */

export const SUNO_INBOUND_PREFIX = 'partners/suno/inbound/'
export const SUNO_SPLIT_PREFIX = 'cdr/suno/split/'
export const SUNO_ARCHIVE_PREFIX = 'cdr/suno/archive/'
export const SAGE_OUTBOUND_PREFIX = 'partners/sage/outbound/'
/** Publisher Puts land here only. Sage owns the rest of the home after the drop. */
export const SAGE_OUTBOUND_INPUT_PREFIX = 'partners/sage/outbound/input/'

/** Shared by the split-log GET and the Sage publisher window. Relay current-object lifecycle. */
export const SUNO_INBOUND_LIST_DAYS = 90

/** Rolling cutoff: `now - SUNO_INBOUND_LIST_DAYS`. Same clock for the page and the publisher. */
export function inboundListSince(now: Date, days = SUNO_INBOUND_LIST_DAYS): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000)
}

/** Inbox JSON cap — List is unbounded on purpose; the page must not hang (R0.4). */
export const SUNO_INBOUND_INBOX_LIST_CAP = 400

/** Split-log GET cap — 90-day `find` is unbounded without this; the page must not hang (R0.4). */
export const SUNO_INBOUND_DROP_LIST_CAP = 400

/**
 * Consumed-history cap on the org file-pipeline GET. Upcoming and gap are
 * uncapped in the same 90-day window — hiding an older importing night is a
 * defect (R0.4). 800 covers 8 kinds × 90 nights plus repairs.
 */
export const SUNO_ORG_INBOUND_FILE_LIST_CAP = 800

/** Sage republish kinds only. Patient / appointment / hearing-aid stay out. */
export const SAGE_BILLING_KINDS = ['sale', 'line_item', 'payment', 'refund', 'adjustment'] as const

export type SageBillingKind = (typeof SAGE_BILLING_KINDS)[number]

/** Live vendor filename tokens. `line_item` is two words on disk. */
export const SAGE_BILLING_VENDOR_TOKEN: Record<SageBillingKind, string> = {
  sale: 'sale',
  line_item: 'line item',
  payment: 'payment',
  refund: 'refund',
  adjustment: 'adjustment',
}

export const SAGE_EXPECTED_JOB_HOUR_UTC = 2

export const SUNO_FEED_KINDS = [
  'patient',
  'appointment',
  'sale',
  'line_item',
  'payment',
  'refund',
  'adjustment',
  'hearing_aid',
] as const

export type SunoFeedKind = (typeof SUNO_FEED_KINDS)[number]

export const SUNO_BULK_FEED_KINDS = [
  'patient',
  'appointment',
  'sale',
  'line_item',
  'payment',
  'refund',
  'adjustment',
] as const satisfies readonly Exclude<SunoFeedKind, 'hearing_aid'>[]

export type SunoBulkFeedKind = (typeof SUNO_BULK_FEED_KINDS)[number]

/**
 * Per-channel capture kinds for the nightly feed. Live harvest/UI-report stay
 * `patient` / `visit` / `line_item` / `invoice`. Sharing `ehr_record_kind =
 * 'patient'` with the feed is hash churn. Phase 5 must use these.
 */
export const SUNO_FEED_CAPTURE_KINDS = ['patient_feed', 'visit_feed', 'line_item_feed'] as const

export type SunoFeedCaptureKind = (typeof SUNO_FEED_CAPTURE_KINDS)[number]

/**
 * CSV-only billing facts. Must not go through applyFeedRow (dual-written helper).
 * Use applyCsvOnlyFeedRow.
 */
export const SUNO_CSV_ONLY_FEED_CAPTURE_KINDS = [
  'invoice_feed',
  'payment_feed',
  'refund_feed',
  'adjustment_feed',
] as const

export type SunoCsvOnlyFeedCaptureKind = (typeof SUNO_CSV_ONLY_FEED_CAPTURE_KINDS)[number]

/**
 * Hearing-aid unique-column overlay. Not dual-write (not in SUNO_FEED_CAPTURE_KINDS)
 * and not a billing CSV-only create (not in SUNO_CSV_ONLY_FEED_CAPTURE_KINDS).
 */
export const SUNO_HEARING_AID_FEED_CAPTURE_KIND = 'hearing_aid_feed' as const

export type SunoHearingAidFeedCaptureKind = typeof SUNO_HEARING_AID_FEED_CAPTURE_KIND

export const SUNO_INBOUND_DROP_STATUSES = ['ok', 'parked', 'failed'] as const
export type SunoInboundDropStatus = (typeof SUNO_INBOUND_DROP_STATUSES)[number]

/**
 * Persisted on a failed inbound drop. Terminal reasons skip later catch-ups;
 * retryable reasons replace the drop in place.
 */
export const SUNO_INBOUND_FAILURE_REASONS = [
  'unknown_kind',
  'kind_disagreement',
  'count_mismatch',
  'put_failed',
  'incomplete',
  'byte_mismatch',
  'record_too_large',
  'internal_error',
  'too_many_practices',
] as const
export type SunoInboundFailureReason = (typeof SUNO_INBOUND_FAILURE_REASONS)[number]

export const SUNO_INBOUND_TERMINAL_FAILURES = [
  'unknown_kind',
  'kind_disagreement',
  'record_too_large',
] as const satisfies readonly SunoInboundFailureReason[]

export const SUNO_INBOUND_RETRYABLE_FAILURES = [
  'count_mismatch',
  'put_failed',
  'incomplete',
  'byte_mismatch',
  'internal_error',
  'too_many_practices',
] as const satisfies readonly SunoInboundFailureReason[]

/** Filename kind, or `unknown` when the vendor name is not a known report. */
export type SunoInboundDropKind = SunoFeedKind | 'unknown'

export function isRetryableInboundFailure(
  reason: string | null | undefined,
): reason is (typeof SUNO_INBOUND_RETRYABLE_FAILURES)[number] {
  return (SUNO_INBOUND_RETRYABLE_FAILURES as readonly string[]).includes(reason ?? '')
}

/** Path-safe practice id for split S3 segments and splitter temp files. */
export function encodeSunoPracticeIdSegment(sunoPracticeId: string): string {
  return encodeURIComponent(sunoPracticeId)
}

/**
 * File-writer statuses. `parked` is drop-level only (`SUNO_INBOUND_DROP_STATUSES`);
 * a practice file row is `ok` or `failed` by design — the splitter never parks a slice.
 */
export const SUNO_INBOUND_FILE_STATUSES = ['ok', 'failed'] as const
export type SunoInboundFileStatus = (typeof SUNO_INBOUND_FILE_STATUSES)[number]

/** Feed importer state on `cdr_inbound_file`. Splitter leaves this null. */
export const SUNO_FEED_IMPORT_STATUSES = ['importing', 'consumed', 'gap'] as const
export type SunoFeedImportStatus = (typeof SUNO_FEED_IMPORT_STATUSES)[number]

/** Required-column subset derived from the per-kind column table. */
export const SUNO_FEED_KIND_REQUIRED_HEADERS: Record<SunoFeedKind, readonly string[]> = {
  patient: sunoFeedRequiredHeaders('patient'),
  appointment: sunoFeedRequiredHeaders('appointment'),
  sale: sunoFeedRequiredHeaders('sale'),
  line_item: sunoFeedRequiredHeaders('line_item'),
  payment: sunoFeedRequiredHeaders('payment'),
  refund: sunoFeedRequiredHeaders('refund'),
  adjustment: sunoFeedRequiredHeaders('adjustment'),
  hearing_aid: sunoFeedRequiredHeaders('hearing_aid'),
}

const FILENAME_KIND_BY_REPORT: Record<string, SunoFeedKind> = {
  patient: 'patient',
  appointment: 'appointment',
  sale: 'sale',
  line_item: 'line_item',
  payment: 'payment',
  refund: 'refund',
  adjustment: 'adjustment',
  hearing_aid: 'hearing_aid',
}

const VENDOR_FILENAME_RE = /^(.+)_report_(\d{2}_\d{2}_\d{4}_\d{2}_\d{2}_\d{2})\.csv$/i

/** Transport hygiene only — BOM, CR, outer whitespace. No case or space folding. */
export function normalizeSunoHeaderName(name: string): string {
  return name
    .replace(/^\uFEFF/, '')
    .replace(/\r/g, '')
    .trim()
}

/** Hearing-aid files use Title Case; bulk kinds use snake_case. */
export function isSunoPracticeIdHeader(name: string): boolean {
  const n = normalizeSunoHeaderName(name)
  return n === 'practice_id' || n === 'Practice Id'
}

/** Bulk kinds end in `*_updated_at`; hearing-aid uses `Updated At`. */
export function isSunoUpdatedAtHeader(name: string): boolean {
  const n = normalizeSunoHeaderName(name)
  return n.endsWith('updated_at') || n === 'Updated At'
}

/** Vendor `MM_DD_YYYY_HH_MM_SS` → our `YYYY_MM_DD_HH_MM_SS`. */
export function vendorStampToDeliveryId(vendorStamp: string): string | null {
  const parts = vendorStamp.split('_')
  if (parts.length !== 6) return null
  const [mm, dd, yyyy, hh, min, ss] = parts
  if (mm == null || dd == null || yyyy == null || hh == null || min == null || ss == null) {
    return null
  }
  if (yyyy.length !== 4 || mm.length !== 2 || dd.length !== 2) return null
  return `${yyyy}_${mm}_${dd}_${hh}_${min}_${ss}`
}

export function decodeS3ObjectKey(key: string): string {
  try {
    return decodeURIComponent(key.replace(/\+/g, ' '))
  } catch {
    return key
  }
}

/** True only for keys under the Suno drop. Sage, split, and archive writes are false. */
export function isSunoInboundKey(key: string): boolean {
  const decoded = decodeS3ObjectKey(key)
  if (decoded.startsWith(SAGE_OUTBOUND_PREFIX)) return false
  if (decoded.startsWith(SUNO_SPLIT_PREFIX)) return false
  if (decoded.startsWith(SUNO_ARCHIVE_PREFIX)) return false
  return decoded.startsWith(SUNO_INBOUND_PREFIX)
}

export function parseSunoVendorFilename(objectKey: string): {
  filenameKind: SunoFeedKind | null
  deliveryId: string | null
} {
  const decoded = decodeS3ObjectKey(objectKey)
  const base = decoded.split('/').pop() ?? decoded
  const match = VENDOR_FILENAME_RE.exec(base)
  if (match == null) {
    return { filenameKind: null, deliveryId: null }
  }
  const report = match[1]!.toLowerCase().replace(/\s+/g, '_')
  const deliveryId = vendorStampToDeliveryId(match[2]!)
  return {
    filenameKind: FILENAME_KIND_BY_REPORT[report] ?? null,
    deliveryId,
  }
}

/**
 * UTC calendar date `YYYY-MM-DD`. Accepts our `YYYY_MM_DD_HH_MM_SS` and
 * leftover vendor `MM_DD_YYYY_HH_MM_SS` drop rows.
 */
export function nightKeyFromDeliveryId(deliveryId: string): string | null {
  const parts = deliveryId.split('_')
  if (parts.length < 3) return null
  const a = parts[0]
  const b = parts[1]
  const c = parts[2]
  if (a == null || b == null || c == null) return null
  if (a.length === 4 && b.length === 2 && c.length === 2) {
    return `${a}-${b}-${c}`
  }
  if (c.length === 4 && a.length === 2 && b.length === 2) {
    return `${c}-${a}-${b}`
  }
  return null
}

/** Most-specific entity key first. Real vendor files carry foreign keys of other kinds. */
export const SUNO_BULK_KEY_PRECEDENCE = [
  ['adjustment_id', 'adjustment'],
  ['refund_id', 'refund'],
  ['payment_id', 'payment'],
  ['sale_item_id', 'line_item'],
  ['sale_id', 'sale'],
  ['appointment_id', 'appointment'],
  ['patient_id', 'patient'],
] as const satisfies readonly [string, SunoBulkFeedKind][]

export function missingRequiredHeaders(
  kind: SunoFeedKind,
  headerNames: readonly string[],
): string[] {
  const normalized = new Set(headerNames.map(normalizeSunoHeaderName))
  return SUNO_FEED_KIND_REQUIRED_HEADERS[kind].filter((col) => !normalized.has(col))
}

export function impliedBulkKind(headerNames: readonly string[]): SunoBulkFeedKind | null {
  const normalized = new Set(headerNames.map(normalizeSunoHeaderName))
  for (const [col, kind] of SUNO_BULK_KEY_PRECEDENCE) {
    if (normalized.has(col)) return kind
  }
  return null
}

export type SunoInboundKindResolve =
  | { ok: true; kind: SunoFeedKind }
  | { ok: false; reason: 'unknown_kind' | 'kind_disagreement'; missingHeaders: string[] }

/**
 * Filename declares the kind; headers verify the required subset and that the
 * most-specific bulk key matches. Hearing-aid skips the bulk-key cross-check.
 */
export function resolveSunoInboundKind(opts: {
  filenameKind: SunoFeedKind | null
  headerNames: readonly string[]
}): SunoInboundKindResolve {
  if (opts.filenameKind == null) {
    return { ok: false, reason: 'unknown_kind', missingHeaders: [] }
  }
  const missing = missingRequiredHeaders(opts.filenameKind, opts.headerNames)
  if (missing.length > 0) {
    return { ok: false, reason: 'kind_disagreement', missingHeaders: missing }
  }
  if (opts.filenameKind !== 'hearing_aid') {
    const implied = impliedBulkKind(opts.headerNames)
    if (implied !== opts.filenameKind) {
      return { ok: false, reason: 'kind_disagreement', missingHeaders: [] }
    }
  }
  return { ok: true, kind: opts.filenameKind }
}

/** EventBridge Object Created pattern: inbound prefix only. */
export function sunoInboundObjectCreatedPattern(bucketName: string): {
  source: string[]
  'detail-type': string[]
  detail: {
    bucket: { name: string[] }
    object: { key: Array<{ prefix: string }> }
  }
} {
  return {
    source: ['aws.s3'],
    'detail-type': ['Object Created'],
    detail: {
      bucket: { name: [bucketName] },
      object: { key: [{ prefix: SUNO_INBOUND_PREFIX }] },
    },
  }
}

export function inboundRowCountOk(opts: {
  rowCount: number
  assigned: number
  rowsUnassigned: number
  rowsMalformed: number
}): boolean {
  return opts.rowCount === opts.assigned + opts.rowsUnassigned + opts.rowsMalformed
}

export function practiceFileS3Key(opts: {
  sunoPracticeId: string
  kind: SunoFeedKind
  deliveryId: string
  versionId: string
}): string {
  return `${SUNO_SPLIT_PREFIX}${encodeSunoPracticeIdSegment(opts.sunoPracticeId)}/${opts.kind}/${opts.deliveryId}_${opts.versionId}.csv`
}

/** Canonical Sage outbound key for a night + billing kind. Stamp is the expected job hour. */
export function sageOutboundS3Key(opts: { kind: SageBillingKind; nightKey: string }): string {
  const [y, m, d] = opts.nightKey.split('-')
  if (y == null || m == null || d == null || y.length !== 4 || m.length !== 2 || d.length !== 2) {
    throw new Error(`sage-publish: invalid nightKey=${opts.nightKey}`)
  }
  const token = SAGE_BILLING_VENDOR_TOKEN[opts.kind]
  const hh = String(SAGE_EXPECTED_JOB_HOUR_UTC).padStart(2, '0')
  return `${SAGE_OUTBOUND_INPUT_PREFIX}${token}_report_${m}_${d}_${y}_${hh}_00_00.csv`
}

export function isSageBillingKind(kind: string): kind is SageBillingKind {
  return (SAGE_BILLING_KINDS as readonly string[]).includes(kind)
}

/** Derived archive key. Version is a final segment so a same-basename repair cannot collide. */
export function archiveInboundS3Key(opts: { sourceKey: string; versionId: string }): string {
  if (opts.versionId.length === 0) {
    throw new Error('suno-split: archive versionId is required')
  }
  if (!isSunoInboundKey(opts.sourceKey)) {
    throw new Error(`suno-split: archive source is not inbound key=${opts.sourceKey}`)
  }
  const decoded = decodeS3ObjectKey(opts.sourceKey)
  const relative = decoded.slice(SUNO_INBOUND_PREFIX.length)
  return `${SUNO_ARCHIVE_PREFIX}${relative}/${encodeURIComponent(opts.versionId)}`
}
