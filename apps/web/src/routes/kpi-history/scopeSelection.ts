export type ScopeParent = {
  id: string
  parentId: string | null
}

export function parentById(nodes: readonly ScopeParent[]): Map<string, string | null> {
  return new Map(nodes.map((node) => [node.id, node.parentId]))
}

export function childrenById(nodes: readonly ScopeParent[]): Map<string, string[]> {
  const children = new Map<string, string[]>()
  for (const node of nodes) {
    if (node.parentId == null) continue
    const list = children.get(node.parentId) ?? []
    list.push(node.id)
    children.set(node.parentId, list)
  }
  return children
}

export type RowPlacement = {
  /** The nearest row above this one, or null for the pooled total. */
  parentId: string | null
  /** 0 is the pooled total. Each step is one level under its parent row. */
  depth: number
  hasChildren: boolean
}

/**
 * Places each table row under the nearest listed row above it in the tree. The pooled total is
 * the top row. With one selected node the total is that node. With several, the total is the
 * pooled selection, so every selected node hangs directly under it.
 */
export function rowPlacements(
  rowIds: readonly string[],
  totalId: string,
  parents: ReadonlyMap<string, string | null>,
): Map<string, RowPlacement> {
  const listed = new Set([totalId, ...rowIds])
  const parentRow = new Map<string, string | null>()
  for (const id of listed) {
    if (id === totalId) {
      parentRow.set(id, null)
      continue
    }
    let cursor = parents.get(id) ?? null
    while (cursor != null && (!listed.has(cursor) || cursor === id)) {
      cursor = parents.get(cursor) ?? null
    }
    parentRow.set(id, cursor ?? totalId)
  }
  const depthOf = (id: string, seen: ReadonlySet<string> = new Set()): number => {
    const parent = parentRow.get(id) ?? null
    if (parent == null || seen.has(id)) return 0
    return depthOf(parent, new Set([...seen, id])) + 1
  }
  const withChildren = new Set([...parentRow.values()].filter((id): id is string => id != null))
  return new Map(
    [...listed].map((id) => [
      id,
      {
        parentId: parentRow.get(id) ?? null,
        depth: depthOf(id),
        hasChildren: withChildren.has(id),
      },
    ]),
  )
}

/** Drops an id when an ancestor is also selected, so a practice and its location count once. */
export function normalizeScopeSelection(
  ids: readonly string[],
  parents: ReadonlyMap<string, string | null>,
): string[] {
  const chosen = new Set(ids)
  return [...chosen].filter((id) => {
    let parent = parents.get(id) ?? null
    while (parent != null) {
      if (chosen.has(parent)) return false
      parent = parents.get(parent) ?? null
    }
    return true
  })
}

function coveringAncestor(
  id: string,
  selected: ReadonlySet<string>,
  parents: ReadonlyMap<string, string | null>,
): string | null {
  let parent = parents.get(id) ?? null
  while (parent != null) {
    if (selected.has(parent)) return parent
    parent = parents.get(parent) ?? null
  }
  return null
}

function hasSelectedDescendant(
  id: string,
  selected: ReadonlySet<string>,
  children: ReadonlyMap<string, readonly string[]>,
): boolean {
  const pending = [...(children.get(id) ?? [])]
  const seen = new Set<string>()
  while (pending.length > 0) {
    const next = pending.pop()
    if (next == null || seen.has(next)) continue
    seen.add(next)
    if (selected.has(next)) return true
    pending.push(...(children.get(next) ?? []))
  }
  return false
}

export function scopeCheckState(
  id: string,
  selected: readonly string[],
  parents: ReadonlyMap<string, string | null>,
  children: ReadonlyMap<string, readonly string[]>,
): boolean | 'indeterminate' {
  const chosen = new Set(selected)
  if (chosen.has(id) || coveringAncestor(id, chosen, parents) != null) return true
  if (hasSelectedDescendant(id, chosen, children)) return 'indeterminate'
  return false
}

export function toggleScopeNode(
  selected: readonly string[],
  id: string,
  parents: ReadonlyMap<string, string | null>,
  children: ReadonlyMap<string, readonly string[]>,
): string[] {
  const chosen = new Set(normalizeScopeSelection(selected, parents))
  const coveredBy = coveringAncestor(id, chosen, parents)
  if (!chosen.has(id) && coveredBy == null) {
    chosen.add(id)
    return normalizeScopeSelection([...chosen], parents)
  }
  if (chosen.has(id)) {
    chosen.delete(id)
    return [...chosen]
  }
  if (coveredBy == null) return [...chosen]
  chosen.delete(coveredBy)
  const path: string[] = []
  let cursor: string | null = id
  while (cursor != null && cursor !== coveredBy) {
    path.push(cursor)
    cursor = parents.get(cursor) ?? null
  }
  path.reverse()
  let node = coveredBy
  for (const step of path) {
    for (const child of children.get(node) ?? []) {
      if (child !== step) chosen.add(child)
    }
    node = step
  }
  return normalizeScopeSelection([...chosen], parents)
}
