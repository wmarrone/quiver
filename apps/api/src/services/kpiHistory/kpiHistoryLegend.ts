import {
  KPI_HISTORY_GROUPS,
  definitionById,
  kpiAlignmentNotice,
  kpiHistoryGroup,
  type DefinitionId,
} from '@quiver/definitions'
import type { KpiHistoryResponse } from '@quiver/types'

export type KpiHistoryLegendEntry = {
  id: string
  label: string
  unit: string
  direction: 'higherIsBetter' | 'lowerIsBetter' | 'neutral'
  lowerIsBetter: boolean
  alignmentNotice: string | null
}

/** Legend for the KPI ids present on this page. One builder for the tool and the measure. */
export function kpiHistoryLegend(body: KpiHistoryResponse): KpiHistoryLegendEntry[] {
  const present = new Set<string>(Object.keys(body.scope.values))
  for (const row of body.breakdown ?? []) {
    for (const id of Object.keys(row.values)) present.add(id)
  }
  const entries: KpiHistoryLegendEntry[] = []
  for (const group of KPI_HISTORY_GROUPS) {
    if (!present.has(group.id)) continue
    const record = kpiHistoryGroup(group.id)
    if (record == null) continue
    const definition = definitionById(group.id as DefinitionId)
    entries.push({
      id: group.id,
      label: definition.label,
      unit: definition.unit,
      direction: record.direction,
      lowerIsBetter: record.lowerIsBetter,
      alignmentNotice: kpiAlignmentNotice(group.id),
    })
  }
  return entries
}
