/** Context codes that still have a name. Always present on an edge-count object. */
export const LIVE_EDGE_CONTEXT_CODES = ['0', '2', '6', '7'] as const

export const ORG_RELATIONSHIP_EDGE_BACKFILL_ACTOR = '1745645100130-SoftDeleteEdgesOfDeactivatedOrgs'

export type EdgeDeactivationCounts = Record<string, number>

/** Keys are context codes as decimal strings. Live codes are present even at zero. */
export function emptyEdgeDeactivationCounts(): EdgeDeactivationCounts {
  return {
    '0': 0,
    '2': 0,
    '6': 0,
    '7': 0,
  }
}

export function addEdgeDeactivationCount(counts: EdgeDeactivationCounts, context: number): void {
  const key = String(context)
  counts[key] = (counts[key] ?? 0) + 1
}
