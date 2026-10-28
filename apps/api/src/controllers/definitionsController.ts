import type { RequestHandler } from 'express'
import { DEFINITIONS, DEFINITION_VERSION, definitionSurfaces } from '@quiver/definitions'
import type { DefinitionListItem, DefinitionsListResponse } from '@quiver/types'

function toListItem(entry: (typeof DEFINITIONS)[number]): DefinitionListItem {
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
  }
}

const body: DefinitionsListResponse = {
  definitionVersion: DEFINITION_VERSION,
  items: DEFINITIONS.map(toListItem),
}

export function createDefinitionsController() {
  const list: RequestHandler = (_req, res) => {
    res.status(200).json(body)
  }
  return { list }
}
