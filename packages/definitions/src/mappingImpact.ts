import type { MappingImpactKind, MappingImpactResponse } from '@quiver/types'
import { DEFINITIONS, type DefinitionId } from './catalog.js'
import { buildDefinitionGraph } from './graph.js'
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
  const graph = buildDefinitionGraph(definitions)
  const affectedIds = graph.downstreamOfAny(ruleIds)
  const datapoints: Array<{ id: string; label: string }> = []
  const kpis: Array<{ id: string; label: string }> = []

  for (const id of affectedIds) {
    const entry = graph.byId.get(id)
    if (entry == null) continue
    if (entry.kind === 'datapoint') {
      datapoints.push({ id: entry.id, label: entry.label })
    } else if (entry.kind === 'kpi') {
      kpis.push({ id: entry.id, label: entry.label })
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
