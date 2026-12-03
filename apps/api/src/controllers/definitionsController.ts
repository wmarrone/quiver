import type { RequestHandler } from 'express'
import {
  DEFINITIONS,
  DEFINITION_VERSION,
  FOCUS_SETS,
  definitionSurfaces,
  kpiAlignmentNotice,
  kpiHelp,
  kpiHistoryGroup,
} from '@quiver/definitions'
import type { DefinitionListItem, DefinitionsListResponse, KpiDefinitionMeta } from '@quiver/types'

function kpiMeta(id: string): KpiDefinitionMeta {
  const group = kpiHistoryGroup(id)
  if (group == null) {
    throw new Error(`KPI ${id} has no history group`)
  }
  return {
    domain: group.domain,
    kpiClass: group.kpiClass,
    direction: group.direction,
    lowerIsBetter: group.lowerIsBetter,
    poolingKind: group.poolingRule.kind,
    poolingNotes: group.poolingRule.notes,
    historySource: group.poolingRule.kind === 'liveQueue' ? 'live-as-of' : 'monthly-snapshot',
    alignmentNotice: kpiAlignmentNotice(id),
  }
}

function toListItem(entry: (typeof DEFINITIONS)[number]): DefinitionListItem {
  const help = kpiHelp(entry.id)
  return {
    id: entry.id,
    kind: entry.kind,
    version: entry.version,
    label: entry.label,
    unit: entry.unit,
    axis: entry.axis,
    plainLanguage: entry.plainLanguage,
    inputs: [...entry.inputs],
    fields: [...entry.fields],
    bucketDate: entry.bucketDate,
    completionClock: entry.completionClock,
    grain: entry.grain,
    effectiveDate: entry.effectiveDate,
    reviewStatus: entry.reviewStatus,
    surfaces: definitionSurfaces(entry.id),
    helpTitle: help?.title ?? null,
    helpText: help?.text ?? null,
    sources: [...entry.sources],
    ...(entry.kind === 'kpi' ? { kpi: kpiMeta(entry.id) } : {}),
  }
}

const body: DefinitionsListResponse = {
  definitionVersion: DEFINITION_VERSION,
  items: DEFINITIONS.map(toListItem),
  focusSets: FOCUS_SETS.map((focusSet) => ({
    id: focusSet.id,
    label: focusSet.label,
    side: focusSet.side,
    items: focusSet.items.map((item) => ({
      rank: item.rank,
      label: item.label,
      ids: [...item.ids],
      note: item.note,
    })),
  })),
}

export function createDefinitionsController() {
  const list: RequestHandler = (_req, res) => {
    res.status(200).json(body)
  }
  return { list }
}
