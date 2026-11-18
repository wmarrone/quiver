export const NOAH_PARSE_REJECTION_REASONS = [
  'over_parse_cap',
  'base64_over_cap',
  'inflate_output_cap',
  'inflate_ratio',
  'doctype',
  'malformed',
  'over_capture_string_cap',
  'over_capture_total_cap',
  'decode_timeout',
  'over_display_cap',
  'over_review_budget',
] as const

export type NoahParseRejectionReason = (typeof NOAH_PARSE_REJECTION_REASONS)[number]

export type NoahParseRejection = {
  status: 'parse_rejected'
  reason: NoahParseRejectionReason
  byteSize: number
}

export function isNoahParseRejection(value: unknown): value is NoahParseRejection {
  if (value == null || typeof value !== 'object') return false
  const record = value as Partial<NoahParseRejection>
  return (
    record.status === 'parse_rejected' &&
    typeof record.reason === 'string' &&
    (NOAH_PARSE_REJECTION_REASONS as readonly string[]).includes(record.reason) &&
    typeof record.byteSize === 'number'
  )
}

export function emptyParseRejectedCounts(): Record<NoahParseRejectionReason, number> {
  return {
    over_parse_cap: 0,
    base64_over_cap: 0,
    inflate_output_cap: 0,
    inflate_ratio: 0,
    doctype: 0,
    malformed: 0,
    over_capture_string_cap: 0,
    over_capture_total_cap: 0,
    decode_timeout: 0,
    over_display_cap: 0,
    over_review_budget: 0,
  }
}
