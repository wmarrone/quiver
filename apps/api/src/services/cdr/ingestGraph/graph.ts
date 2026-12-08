import type { GraphNodeId, HarvestRunnerKind } from './kinds'
import { GRAPH_HARVEST_KIND } from './kinds'

export type EdgeStrength = 'hard' | 'soft'

export type SatisfactionStrategy = 'defer' | 'fetch-one'

export type GraphNode = {
  id: GraphNodeId
  harvestKind: HarvestRunnerKind | null
  harvestRunner: boolean
  profile: 'metadata' | 'csv' | 'api'
}

/**
 * How a hard edge waits. Soft edges are null (write null + backfill).
 * `patient_csv_imported_at` is the named file-level gate — not `cdr_patient` nonempty.
 * `parent_row` is this child's parent fact. Same-night parent *file* wait is
 * `parentFileWait`, not this field (a missing window after send-empty proceeds).
 */
export type EdgeWait = 'parent_row' | 'patient_csv_imported_at'

export type GraphEdge = {
  from: GraphNodeId
  to: GraphNodeId
  strength: EdgeStrength
  /** Batch (nightly file / HTTP harvest) defers. Webhook (HIMSA) may fetch-one — declare only. */
  satisfaction: { batch: SatisfactionStrategy; webhook: SatisfactionStrategy }
  wait: EdgeWait | null
}

const BATCH_DEFER_WEBHOOK_FETCH = {
  batch: 'defer',
  webhook: 'fetch-one',
} as const satisfies GraphEdge['satisfaction']

function node(id: GraphNodeId, profile: GraphNode['profile'], harvestRunner: boolean): GraphNode {
  return {
    id,
    profile,
    harvestRunner,
    harvestKind: GRAPH_HARVEST_KIND[id] ?? null,
  }
}

export const INGEST_NODES: readonly GraphNode[] = [
  node('staff', 'metadata', true),
  node('referral_source', 'metadata', true),
  node('managed_care_plan', 'metadata', true),
  node('tag', 'metadata', true),
  node('clinic', 'metadata', true),
  node('appointment_type', 'metadata', true),
  node('insurer', 'metadata', false),
  node('patient', 'csv', true),
  node('appointment', 'csv', true),
  node('sale', 'csv', false),
  node('line_item', 'csv', false),
  node('payment', 'csv', false),
  node('refund', 'csv', false),
  node('adjustment', 'csv', false),
  node('hearing_aid', 'csv', false),
  node('policy', 'api', true),
  node('device', 'api', true),
  node('noah_clinical', 'api', false),
  node('sale_item', 'api', true),
  node('intake_submission', 'api', true),
]

function edge(
  from: GraphNodeId,
  to: GraphNodeId,
  strength: EdgeStrength,
  wait: EdgeWait | null = strength === 'hard' ? 'parent_row' : null,
): GraphEdge {
  return { from, to, strength, satisfaction: BATCH_DEFER_WEBHOOK_FETCH, wait }
}

/** Architecture §8 mermaid. Solid = hard; dotted = soft. */
export const INGEST_EDGES: readonly GraphEdge[] = [
  edge('clinic', 'patient', 'soft'),
  edge('clinic', 'appointment', 'soft'),
  edge('clinic', 'sale', 'soft'),
  edge('clinic', 'payment', 'soft'),
  edge('appointment_type', 'appointment', 'soft'),
  edge('appointment_type', 'patient', 'soft'),
  edge('insurer', 'payment', 'soft'),
  edge('insurer', 'refund', 'soft'),
  edge('insurer', 'adjustment', 'soft'),
  edge('patient', 'appointment', 'hard'),
  edge('patient', 'sale', 'hard'),
  edge('patient', 'policy', 'hard', 'patient_csv_imported_at'),
  edge('patient', 'device', 'hard', 'patient_csv_imported_at'),
  edge('patient', 'hearing_aid', 'hard', 'patient_csv_imported_at'),
  edge('patient', 'noah_clinical', 'hard', 'patient_csv_imported_at'),
  edge('patient', 'sale_item', 'hard', 'patient_csv_imported_at'),
  edge('sale', 'line_item', 'hard'),
  edge('sale', 'payment', 'hard'),
  edge('sale', 'refund', 'hard'),
  edge('sale', 'adjustment', 'hard'),
  edge('sale', 'sale_item', 'hard'),
  edge('appointment', 'sale', 'soft'),
  edge('line_item', 'payment', 'soft'),
  edge('line_item', 'refund', 'soft'),
  edge('line_item', 'adjustment', 'soft'),
  edge('staff', 'appointment', 'soft'),
  edge('staff', 'sale', 'soft'),
  edge('staff', 'patient', 'soft'),
  edge('staff', 'line_item', 'soft'),
  edge('staff', 'payment', 'soft'),
  edge('staff', 'refund', 'soft'),
  edge('staff', 'adjustment', 'soft'),
  edge('insurer', 'patient', 'soft'),
  edge('referral_source', 'patient', 'soft'),
  edge('referral_source', 'appointment', 'soft'),
  edge('managed_care_plan', 'patient', 'soft'),
  edge('tag', 'patient', 'soft'),
  edge('patient', 'intake_submission', 'soft'),
  edge('appointment', 'intake_submission', 'soft'),
]

export const INGEST_NODE_BY_ID: ReadonlyMap<GraphNodeId, GraphNode> = new Map(
  INGEST_NODES.map((n) => [n.id, n]),
)
