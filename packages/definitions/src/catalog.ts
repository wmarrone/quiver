import { DATAPOINTS } from './datapointsCatalog.js'
import { KPIS } from './kpisCatalog.js'
import { RULES } from './rulesCatalog.js'
import type { DefinitionEntry } from './schema.js'

export const DEFINITIONS = [...RULES, ...DATAPOINTS, ...KPIS] as const

export type DefinitionId = (typeof DEFINITIONS)[number]['id']

const byId = new Map<DefinitionId, DefinitionEntry>(DEFINITIONS.map((item) => [item.id, item]))

export function definitionById(id: DefinitionId): DefinitionEntry {
  const found = byId.get(id)
  if (found == null) {
    throw new Error(`Unknown definition: ${id}`)
  }
  return found
}
