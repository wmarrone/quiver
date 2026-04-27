/**
 * `includeDeactivated` and similar: true when `1`, `true` (any case), or boolean `true`.
 */
export function parseBoolQuery(v: unknown): boolean {
  if (v == null) {
    return false
  }
  if (typeof v === 'string') {
    return v === '1' || v.toLowerCase() === 'true'
  }
  return v === true
}
