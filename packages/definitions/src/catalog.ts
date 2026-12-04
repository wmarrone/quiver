import { DATAPOINTS } from './datapointsCatalog.js'
import { KPIS } from './kpisCatalog.js'
import { RULES } from './rulesCatalog.js'
import type { DefinitionEntry } from './schema.js'
import { SOURCES_BY_DEFINITION_ID } from './sourcesCatalog.js'

const RAW_DEFINITIONS = [...RULES, ...DATAPOINTS, ...KPIS] as const

export type DefinitionId = (typeof RAW_DEFINITIONS)[number]['id']

export type CatalogDefinitionEntry = DefinitionEntry & { readonly id: DefinitionId }

export const DEFINITIONS: readonly CatalogDefinitionEntry[] = RAW_DEFINITIONS.map((item) => ({
  ...item,
  sources: SOURCES_BY_DEFINITION_ID[item.id] ?? item.sources,
})) as readonly CatalogDefinitionEntry[]

const byId = new Map<DefinitionId, DefinitionEntry>(
  DEFINITIONS.map((item) => [item.id as DefinitionId, item]),
)

export function definitionById(id: DefinitionId): DefinitionEntry {
  const found = byId.get(id)
  if (found == null) {
    throw new Error(`Unknown definition: ${id}`)
  }
  return found
}
