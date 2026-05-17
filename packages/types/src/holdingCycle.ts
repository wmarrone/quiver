/**
 * Returns true if adding a holding edge sourceOrgId → targetOrgId would close a cycle.
 * Traverses existing active holding edges forward from targetOrgId.
 */
export function holdingCycleWouldExistWithEdges(
  holdingEdges: ReadonlyArray<{ sourceOrgId: number; targetOrgId: number }>,
  sourceOrgId: number,
  targetOrgId: number,
): boolean {
  if (sourceOrgId === targetOrgId) {
    return true
  }
  const adj = new Map<number, number[]>()
  for (const e of holdingEdges) {
    const list = adj.get(e.sourceOrgId) ?? []
    list.push(e.targetOrgId)
    adj.set(e.sourceOrgId, list)
  }
  const visited = new Set<number>()
  const queue: number[] = [targetOrgId]
  while (queue.length > 0) {
    const current = queue.shift()!
    if (visited.has(current)) {
      continue
    }
    visited.add(current)
    for (const next of adj.get(current) ?? []) {
      if (next === sourceOrgId) {
        return true
      }
      if (!visited.has(next)) {
        queue.push(next)
      }
    }
  }
  return false
}
