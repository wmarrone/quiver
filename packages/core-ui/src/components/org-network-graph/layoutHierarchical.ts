import dagre from '@dagrejs/dagre'

const NODE_WIDTH = 220
const NODE_HEIGHT = 96

export type LayoutNodeInput = { id: string }
export type LayoutEdgeInput = { id: string; source: string; target: string }

export type LayoutPosition = { x: number; y: number }

/**
 * Top-to-bottom dagre layout. Returns positions keyed by node id.
 */
export function layoutHierarchical(
  nodes: LayoutNodeInput[],
  edges: LayoutEdgeInput[],
): Map<string, LayoutPosition> {
  const g = new dagre.graphlib.Graph()
  g.setDefaultEdgeLabel(() => ({}))
  g.setGraph({ rankdir: 'TB', nodesep: 72, ranksep: 96, marginx: 24, marginy: 24 })

  for (const n of nodes) {
    g.setNode(n.id, { width: NODE_WIDTH, height: NODE_HEIGHT })
  }
  for (const e of edges) {
    g.setEdge(e.source, e.target)
  }

  dagre.layout(g)

  const out = new Map<string, LayoutPosition>()
  for (const n of nodes) {
    const node = g.node(n.id)
    if (node != null) {
      out.set(n.id, {
        x: node.x - NODE_WIDTH / 2,
        y: node.y - NODE_HEIGHT / 2,
      })
    }
  }
  return out
}
