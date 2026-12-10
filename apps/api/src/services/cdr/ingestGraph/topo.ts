import { INGEST_EDGES, INGEST_NODES, type GraphEdge } from './graph'
import {
  GRAPH_HARVEST_KIND,
  METADATA_HARVEST_KIND_SET,
  type GraphNodeId,
  type HarvestRunnerKind,
  type METADATA_HARVEST_KINDS,
} from './kinds'

export function topoSort(
  nodeIds: readonly GraphNodeId[],
  edges: readonly Pick<GraphEdge, 'from' | 'to'>[],
  tieBreak: readonly string[],
): GraphNodeId[] {
  const nodeSet = new Set(nodeIds)
  const incoming = new Map<GraphNodeId, number>()
  const adj = new Map<GraphNodeId, GraphNodeId[]>()
  for (const id of nodeIds) {
    incoming.set(id, 0)
    adj.set(id, [])
  }
  for (const edge of edges) {
    if (!nodeSet.has(edge.from) || !nodeSet.has(edge.to)) continue
    adj.get(edge.from)!.push(edge.to)
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1)
  }

  const tie = (a: GraphNodeId, b: GraphNodeId): number => {
    const ia = tieBreak.indexOf(a)
    const ib = tieBreak.indexOf(b)
    const sa = ia === -1 ? Number.MAX_SAFE_INTEGER : ia
    const sb = ib === -1 ? Number.MAX_SAFE_INTEGER : ib
    if (sa !== sb) return sa - sb
    return a.localeCompare(b)
  }

  const ready = nodeIds.filter((id) => incoming.get(id) === 0).sort(tie)
  const out: GraphNodeId[] = []
  while (ready.length > 0) {
    const n = ready.shift()!
    out.push(n)
    for (const m of adj.get(n) ?? []) {
      const next = (incoming.get(m) ?? 0) - 1
      incoming.set(m, next)
      if (next === 0) {
        ready.push(m)
        ready.sort(tie)
      }
    }
  }
  if (out.length !== nodeIds.length) {
    throw new Error('ingest graph is cyclic')
  }
  return out
}

export function orderSatisfiesEdges(
  order: readonly string[],
  edges: readonly { from: string; to: string }[],
): boolean {
  const index = new Map(order.map((id, i) => [id, i]))
  for (const edge of edges) {
    const from = index.get(edge.from)
    const to = index.get(edge.to)
    if (from == null || to == null) continue
    if (from >= to) return false
  }
  return true
}

const ALL_NODE_IDS = INGEST_NODES.map((n) => n.id)
const FEED_TIEBREAK: readonly GraphNodeId[] = [
  'staff',
  'referral_source',
  'managed_care_plan',
  'tag',
  'clinic',
  'appointment_type',
  'insurer',
  'patient',
  'appointment',
  'sale',
  'line_item',
  'payment',
  'refund',
  'adjustment',
  'hearing_aid',
  'policy',
  'device',
  'noah_clinical',
  'sale_item',
  'intake_submission',
]

/** Full graph — Phase 5+ import order. Includes CSV kinds and `hearing_aid` (no harvest runner). */
export const feedImportOrder: readonly GraphNodeId[] = topoSort(
  ALL_NODE_IDS,
  INGEST_EDGES,
  FEED_TIEBREAK,
)

const RUNNER_NODES = INGEST_NODES.filter((n) => n.harvestRunner)
const RUNNER_IDS = RUNNER_NODES.map((n) => n.id)
const RUNNER_EDGES = INGEST_EDGES.filter((e) => {
  const from = INGEST_NODES.find((n) => n.id === e.from)
  const to = INGEST_NODES.find((n) => n.id === e.to)
  return from?.harvestRunner === true && to?.harvestRunner === true
})

const harvestRunnerGraphOrder = topoSort(RUNNER_IDS, RUNNER_EDGES, [
  'clinic',
  'staff',
  'appointment_type',
  'tag',
  'managed_care_plan',
  'referral_source',
  'patient',
  'policy',
  'appointment',
  'device',
  'sale_item',
  'intake_submission',
])

function toHarvestKind(id: GraphNodeId): HarvestRunnerKind {
  const kind = GRAPH_HARVEST_KIND[id]
  if (kind == null) {
    throw new Error(`ingest graph: runner node ${id} has no harvest kind alias`)
  }
  return kind
}

/**
 * Runner subgraph only. `hearing_aid` and `noah_clinical` are not in this list.
 * `patient_policy` is the practice-wide insurance-policy list (canonical harvest).
 */
export const harvestRunnerOrder: readonly HarvestRunnerKind[] =
  harvestRunnerGraphOrder.map(toHarvestKind)

export const metadataHarvestOrder: readonly (typeof METADATA_HARVEST_KINDS)[number][] =
  harvestRunnerOrder.filter((k): k is (typeof METADATA_HARVEST_KINDS)[number] =>
    METADATA_HARVEST_KIND_SET.has(k),
  )

export const harvestRunnerKindEdges: readonly { from: HarvestRunnerKind; to: HarvestRunnerKind }[] =
  RUNNER_EDGES.map((e) => ({
    from: toHarvestKind(e.from),
    to: toHarvestKind(e.to),
  }))
