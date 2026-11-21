/** Practices under `groupId`. Uses the financial tree's child links, including nested networks. */
export function descendantPracticeIds(
  tree: {
    orgIds: readonly number[]
    parentByPracticeId: ReadonlyMap<number, number | null>
    childIds?: ReadonlyMap<number, readonly number[]>
  },
  groupId: number,
): number[] {
  const children = tree.childIds
  if (children == null || children.size === 0) {
    return tree.orgIds.filter((id) => tree.parentByPracticeId.get(id) === groupId)
  }
  const practices = new Set(tree.orgIds)
  const found: number[] = []
  const pending = [...(children.get(groupId) ?? [])]
  const seen = new Set<number>([groupId])
  while (pending.length > 0) {
    const id = pending.pop()
    if (id == null || seen.has(id)) continue
    seen.add(id)
    if (practices.has(id)) found.push(id)
    for (const child of children.get(id) ?? []) pending.push(child)
  }
  return found.sort((a, b) => a - b)
}
