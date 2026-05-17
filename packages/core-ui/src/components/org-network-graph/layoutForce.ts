import type { LayoutEdgeInput, LayoutNodeInput, LayoutPosition } from './layoutHierarchical.js'

/** Stable pseudo-random offset from org id for seed positions. */
function seedOffset(id: string, axis: 'x' | 'y'): number {
  let h = 0
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0
  }
  const v = Math.abs(h)
  return axis === 'x' ? (v % 800) + 40 : ((v >> 8) % 600) + 40
}

/**
 * Lightweight force-directed fallback: seeded grid with mild repulsion iterations.
 */
export function layoutForce(
  nodes: LayoutNodeInput[],
  edges: LayoutEdgeInput[],
): Map<string, LayoutPosition> {
  const positions = new Map<string, LayoutPosition>()
  for (const n of nodes) {
    positions.set(n.id, { x: seedOffset(n.id, 'x'), y: seedOffset(n.id, 'y') })
  }

  const iterations = 30
  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i]!
        const b = nodes[j]!
        const pa = positions.get(a.id)!
        const pb = positions.get(b.id)!
        const dx = pb.x - pa.x
        const dy = pb.y - pa.y
        const dist = Math.max(Math.hypot(dx, dy), 1)
        const force = 1200 / (dist * dist)
        const fx = (dx / dist) * force
        const fy = (dy / dist) * force
        pa.x -= fx
        pa.y -= fy
        pb.x += fx
        pb.y += fy
      }
    }
    for (const e of edges) {
      const pa = positions.get(e.source)
      const pb = positions.get(e.target)
      if (pa == null || pb == null) {
        continue
      }
      const dx = pb.x - pa.x
      const dy = pb.y - pa.y
      const dist = Math.max(Math.hypot(dx, dy), 1)
      const pull = dist * 0.02
      pa.x += (dx / dist) * pull
      pa.y += (dy / dist) * pull
      pb.x -= (dx / dist) * pull
      pb.y -= (dy / dist) * pull
    }
  }

  return positions
}
