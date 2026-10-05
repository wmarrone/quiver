import { hashMeasureDataForDedup } from './noahClinicalUpsert'

const CONTENT_DEDUP_WINDOW_MS = 60_000

export type KbMeasureCandidate = {
  noahSource: string | null
  observedAt: Date | null
  data: Record<string, unknown>
  ehrId: string | null
}

/**
 * Hash match first, then a single KB row in the ±60s window.
 * Limited to `noah_kb_export` and an `ehr_id` that still starts with `noah-kb:`.
 * A KB row that already adopted a real action id is not moved onto a different action.
 * A local KB time and a UTC ES time for the same content still match on the hash.
 */
export function pickKbMeasureToMove(
  rows: readonly KbMeasureCandidate[],
  incoming: { observedAt: Date; data: Record<string, unknown> },
): KbMeasureCandidate | null {
  const kbRows = rows.filter(
    (row) => row.noahSource === 'noah_kb_export' && row.ehrId?.startsWith('noah-kb:') === true,
  )
  const projectedHash = hashMeasureDataForDedup(incoming.data)
  const hashMatch = kbRows.find((row) => hashMeasureDataForDedup(row.data) === projectedHash)
  if (hashMatch != null) return hashMatch

  const windowStart = incoming.observedAt.getTime() - CONTENT_DEDUP_WINDOW_MS
  const windowEnd = incoming.observedAt.getTime() + CONTENT_DEDUP_WINDOW_MS
  const inWindow = kbRows.filter((row) => {
    if (row.observedAt == null) return false
    const at = row.observedAt.getTime()
    return at >= windowStart && at <= windowEnd
  })
  if (inWindow.length === 1) return inWindow[0]!
  return null
}
