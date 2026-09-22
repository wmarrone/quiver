/** Suno catalog code (`EHR_SYSTEMS`). Hard-coded so the one-time clear stays stable. */
export const SUNO_EHR_SYSTEM_CODE = 1

/**
 * Rows the Phase 5 one-time UPDATE must clear: Suno API `is_active` stamps
 * written before the feed. A feed tombstone (`csv_source_updated_at` set) stays.
 */
export function shouldClearSunoApiDeactivatedAt(row: {
  ehrSystem: number | null
  deactivatedAt: Date | null
  csvSourceUpdatedAt: Date | null
}): boolean {
  return (
    row.ehrSystem === SUNO_EHR_SYSTEM_CODE &&
    row.deactivatedAt != null &&
    row.csvSourceUpdatedAt == null
  )
}
