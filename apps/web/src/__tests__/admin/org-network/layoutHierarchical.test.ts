import { layoutHierarchical } from '@quiver/core-ui/components/org-network-graph'
import { describe, expect, it } from 'vitest'

describe('layoutHierarchical', () => {
  it('returns deterministic positions for a fixed chain', () => {
    const nodes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    const edges = [
      { id: 'e1', source: 'a', target: 'b' },
      { id: 'e2', source: 'b', target: 'c' },
    ]
    const p1 = layoutHierarchical(nodes, edges)
    const p2 = layoutHierarchical(nodes, edges)
    expect(p1.get('a')).toEqual(p2.get('a'))
    expect(p1.get('b')!.y).toBeGreaterThan(p1.get('a')!.y)
    expect(p1.get('c')!.y).toBeGreaterThan(p1.get('b')!.y)
  })
})
