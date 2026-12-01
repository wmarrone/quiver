/**
 * Human-readable trigger label for `cdr_ingestion_run.source_ref` in Recent sync runs.
 */
export function formatSyncRunSourceLabel(sourceRef: string): string {
  if (sourceRef === 'suno-scheduled-incremental' || sourceRef === 'suno-scheduled-full') {
    return 'Scheduled'
  }
  if (sourceRef === 'suno-visit-window-tier2') {
    return 'Visit window (Tier 2)'
  }
  if (sourceRef === 'suno-visit-window-catch-up') {
    return 'Visit window (Catch-up)'
  }
  return 'Operator'
}
