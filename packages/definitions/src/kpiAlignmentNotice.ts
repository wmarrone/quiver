import { DEFINITIONS } from './catalog.js'
import { NOT_YET_REFLECTED } from './clocks.js'
import { KPI_HISTORY_GROUPS } from './kpiHistoryGroups.js'

/**
 * True when `startId` reaches `targetId` by following catalog inputs.
 * A missing id does not reach anything.
 */
export function reaches(
  startId: string,
  targetId: string,
  definitions: readonly { id: string; inputs: readonly string[] }[] = DEFINITIONS,
): boolean {
  const seen = new Set<string>()
  const stack = [startId]
  while (stack.length > 0) {
    const id = stack.pop()
    if (id == null || seen.has(id)) continue
    seen.add(id)
    if (id === targetId) return true
    const entry = definitions.find((row) => row.id === id)
    if (entry == null) continue
    for (const input of entry.inputs) stack.push(input)
  }
  return false
}

/**
 * One sentence when this KPI, or something it is derived from, is still pending.
 * The list is the catalog graph, not a hard-coded set of KPI ids.
 */
export function kpiAlignmentNotice(
  kpiId: string,
  definitions: readonly {
    id: string
    plainLanguage: string
    inputs: readonly string[]
  }[] = DEFINITIONS,
): string | null {
  const pending = definitions.some(
    (entry) =>
      entry.plainLanguage.includes(NOT_YET_REFLECTED) &&
      (entry.id === kpiId || reaches(kpiId, entry.id, definitions)),
  )
  if (!pending) return null
  return 'Not yet reflected in reported numbers.'
}

export function kpiAlignmentNoticeIds(): readonly string[] {
  return KPI_HISTORY_GROUPS.map((row) => row.id).filter((id) => kpiAlignmentNotice(id) != null)
}
