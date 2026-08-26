import type { ArchimedesPlannerBreakoutNode } from '@quiver/types'

/** Count location + unattributed leaves for tree-vs-flat gating. */
export function countBreakoutLocationScope(nodes: readonly ArchimedesPlannerBreakoutNode[]): number {
  return nodes.filter((n) => n.kind === 'location' || n.kind === 'unattributed').length
}
