import type { MappingImpactKind, MappingImpactResponse } from '@quiver/types'
import { DEFINITIONS, type DefinitionId } from './catalog.js'
import type { DefinitionEntry } from './schema.js'

/**
 * Maps each operator/admin mapping kind (R11) to its root rule definition ID(s)
 * in the definitions catalog. Downstream datapoints and KPIs are derived by walking
 * `inputs` in reverse — never hardcoded.
 */
export const MAPPING_IMPACT_RULES: Readonly<Record<MappingImpactKind, readonly DefinitionId[]>> = {
  adjustment_type: ['rule.price-concession-types'],
  appointment_type: ['rule.testing-appointment'],
  fee: ['rule.tpa-fee-role'],
  ehr_staff_provider: ['rule.ehr-staff-provider'],
}

/**
 * Walk `inputs` edges in reverse from the mapping kind's rule node(s) to discover
 * every downstream datapoint and KPI affected when a mapping changes.
 */
export function computeMappingImpact(
  kind: MappingImpactKind,
  definitions: readonly DefinitionEntry[] = DEFINITIONS,
): MappingImpactResponse {
  const ruleIds = [...MAPPING_IMPACT_RULES[kind]]
  const dependentsByInput = new Map<string, DefinitionEntry[]>()
  for (const entry of definitions) {
    for (const inputId of entry.inputs) {
      const list = dependentsByInput.get(inputId) ?? []
      list.push(entry)
      dependentsByInput.set(inputId, list)
    }
  }

  const visited = new Set<string>(ruleIds)
  const queue: string[] = [...ruleIds]
  const datapoints: Array<{ id: string; label: string }> = []
  const kpis: Array<{ id: string; label: string }> = []

  while (queue.length > 0) {
    const current = queue.shift()!
    const nextEntries = dependentsByInput.get(current) ?? []
    for (const entry of nextEntries) {
      if (visited.has(entry.id)) continue
      visited.add(entry.id)
      queue.push(entry.id)
      if (entry.kind === 'datapoint') {
        datapoints.push({ id: entry.id, label: entry.label })
      } else if (entry.kind === 'kpi') {
        kpis.push({ id: entry.id, label: entry.label })
      }
    }
  }

  datapoints.sort((a, b) => a.id.localeCompare(b.id))
  kpis.sort((a, b) => a.id.localeCompare(b.id))

  return {
    kind,
    ruleIds,
    datapoints,
    kpis,
  }
}
