/**
 * Shared visit status normalization and exclusion rules for CDR consumers
 * (care visit workspace later-visit lock and Suno launch lookup).
 */

const EXCLUDED_VISIT_STATUSES: ReadonlySet<string> = new Set([
  'canceled',
  'no_show',
  'rescheduled',
  'draft',
])

/** Normalize a nullable EHR visit status for case- and whitespace-insensitive comparisons. */
export function normalizeVisitStatus(status: string | null | undefined): string {
  return (status ?? '').trim().toLowerCase()
}

/**
 * Single source of truth for excluded visit statuses (canceled, no_show, rescheduled, draft).
 * A null/empty status is never excluded.
 */
export function isExcludedVisitStatus(status: string | null | undefined): boolean {
  return EXCLUDED_VISIT_STATUSES.has(normalizeVisitStatus(status))
}
