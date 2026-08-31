import type { NoahClinicalActionSource } from '../../cdr/adapters/suno/noahClinicalAction'

/** Higher number wins. Rank first; capture hash is the same-source revision signal. */
export const NOAH_CLINICAL_SOURCE_RANK = {
  suno_api: 1,
  noah_kb_export: 2,
  noah_es_api: 3,
} as const

export type NoahMeasureMergeApplied = 'full' | 'fill' | 'skip'

/**
 * Fields the rank merge owns. `data` fill is top-level keys only (R0.5) —
 * never recurse into ears / tone trees, never replace a populated key from a
 * lower-rank source. Higher rank replaces `data` as a blob.
 */
export type NoahMeasureMergeFields = {
  data: Record<string, unknown>
  visitId: string | null
  deviceId: number | null
  observedAt: Date | null
  ehrCreatedAt: Date | null
  ehrUpdatedAt: Date | null
  sourceCaptureId: string | null
  noahSource: string
  deactivatedAt?: Date | null
}

export function noahSourceRank(source: NoahClinicalActionSource): number {
  switch (source) {
    case 'suno_api':
      return NOAH_CLINICAL_SOURCE_RANK.suno_api
    case 'noah_kb_export':
      return NOAH_CLINICAL_SOURCE_RANK.noah_kb_export
    case 'noah_es_api':
      return NOAH_CLINICAL_SOURCE_RANK.noah_es_api
    default: {
      const _exhaustive: never = source
      throw new Error(`Unknown Noah clinical source: ${String(_exhaustive)}`)
    }
  }
}

export function parseStoredNoahSource(value: string): NoahClinicalActionSource {
  switch (value) {
    case 'suno_api':
    case 'noah_kb_export':
    case 'noah_es_api':
      return value
    default:
      throw new Error(`Unknown stored noah_source: ${value}`)
  }
}

function isEmptyData(data: Record<string, unknown> | null | undefined): boolean {
  return data == null || Object.keys(data).length === 0
}

function fillTopLevelData(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...existing }
  for (const [key, value] of Object.entries(incoming)) {
    if (next[key] === undefined || next[key] === null) {
      next[key] = value
    }
  }
  return next
}

export function mergeNoahMeasureByRank(params: {
  existing: NoahMeasureMergeFields | null
  incoming: NoahMeasureMergeFields
  incomingSource: NoahClinicalActionSource
  captureWasNew: boolean
}): { row: NoahMeasureMergeFields; applied: NoahMeasureMergeApplied } {
  const incomingRow: NoahMeasureMergeFields = {
    ...params.incoming,
    data: { ...params.incoming.data },
    noahSource: params.incomingSource,
  }

  if (params.existing == null) {
    return { row: incomingRow, applied: 'full' }
  }

  const existingSource = parseStoredNoahSource(params.existing.noahSource)
  const existingRank = noahSourceRank(existingSource)
  const incomingRank = noahSourceRank(params.incomingSource)

  if (incomingRank > existingRank) {
    return { row: incomingRow, applied: 'full' }
  }

  if (incomingRank === existingRank) {
    if (!params.captureWasNew) {
      return { row: params.existing, applied: 'skip' }
    }
    return { row: incomingRow, applied: 'full' }
  }

  const existingData = params.existing.data
  const filledData = isEmptyData(existingData)
    ? { ...params.incoming.data }
    : fillTopLevelData(existingData, params.incoming.data)

  const filledRow: NoahMeasureMergeFields = {
    ...params.existing,
    data: filledData,
    visitId: params.existing.visitId ?? params.incoming.visitId,
    deviceId: params.existing.deviceId ?? params.incoming.deviceId,
  }

  // No-op fill is skip: nothing to persist, so the caller must not save or
  // retarget provenance. A true fill still keeps existing noah_source.
  const unchanged =
    filledRow.visitId === params.existing.visitId &&
    filledRow.deviceId === params.existing.deviceId &&
    JSON.stringify(filledRow.data) === JSON.stringify(params.existing.data)
  if (unchanged) {
    return { row: params.existing, applied: 'skip' }
  }

  return { row: filledRow, applied: 'fill' }
}
