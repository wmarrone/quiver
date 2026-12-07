import type {
  DefinitionKind,
  DefinitionSourceBinding,
  FocusSetId,
  FocusSetSide,
  ReviewStatus,
} from '@quiver/types'

export type FocusSetItemLike = {
  readonly rank: number
  readonly label: string
  readonly ids: readonly string[]
  readonly note: string
}

export type FocusSetLike = {
  readonly id: FocusSetId
  readonly label: string
  readonly side: FocusSetSide
  readonly items: readonly FocusSetItemLike[]
}

export type DefinitionGraphNode = {
  readonly id: string
  readonly kind: DefinitionKind
  readonly label: string
  readonly inputs: readonly string[]
  readonly reviewStatus?: ReviewStatus
  readonly sources?: readonly DefinitionSourceBinding[]
}

export type InheritedSourceBinding = {
  readonly source: DefinitionSourceBinding
  readonly viaIds: readonly string[]
}

export type FocusItemBadgeStatus = ReviewStatus | 'not-yet-defined'

export type FocusMembership = {
  readonly focusSetId: FocusSetId
  readonly focusSetLabel: string
  readonly rank: number
  readonly itemLabel: string
  readonly badgeStatus: FocusItemBadgeStatus
  readonly note: string
}

export type DownstreamImpact<T extends DefinitionGraphNode> = {
  readonly kpis: readonly T[]
  readonly otherCount: number
  readonly allIds: ReadonlySet<string>
}

export type DefinitionGraph<T extends DefinitionGraphNode> = {
  readonly byId: ReadonlyMap<string, T>
  directInputs(id: string): readonly T[]
  directDependents(id: string): readonly T[]
  upstreamOf(id: string): ReadonlySet<string>
  downstreamOf(id: string): ReadonlySet<string>
  downstreamOfAny(seedIds: readonly string[]): ReadonlySet<string>
  downstreamImpact(id: string): DownstreamImpact<T>
  provisionalUpstreamOf(id: string): readonly T[]
  upstreamSourcesOf(id: string): readonly InheritedSourceBinding[]
}

const REVIEW_STATUS_ORDER: Readonly<Record<ReviewStatus, number>> = {
  'provisional-pending-sme': 0,
  'as-built': 1,
  'sme-approved': 2,
}

/**
 * Pure dependency graph over definition entries or API list items.
 * Inverting `inputs` is the sole source of dependents and downstream impact.
 */
export function buildDefinitionGraph<T extends DefinitionGraphNode>(
  nodes: readonly T[],
): DefinitionGraph<T> {
  const byId = new Map<string, T>()
  for (const node of nodes) {
    byId.set(node.id, node)
  }

  const directInputsById = new Map<string, T[]>()
  const directDependentsById = new Map<string, T[]>()

  for (const node of nodes) {
    const seenInputs = new Set<string>()
    const resolvedInputs: T[] = []
    for (const inputId of node.inputs) {
      if (seenInputs.has(inputId)) continue
      seenInputs.add(inputId)

      const inputNode = byId.get(inputId)
      if (inputNode != null) {
        resolvedInputs.push(inputNode)
      }

      const dependents = directDependentsById.get(inputId) ?? []
      dependents.push(node)
      directDependentsById.set(inputId, dependents)
    }
    directInputsById.set(node.id, resolvedInputs)
  }

  for (const dependents of directDependentsById.values()) {
    dependents.sort((a, b) => a.id.localeCompare(b.id))
  }

  function directInputs(id: string): readonly T[] {
    return directInputsById.get(id) ?? []
  }

  function directDependents(id: string): readonly T[] {
    return directDependentsById.get(id) ?? []
  }

  function upstreamOf(id: string): ReadonlySet<string> {
    const visited = new Set<string>([id])
    const result = new Set<string>()
    const queue: string[] = [id]
    while (queue.length > 0) {
      const current = queue.shift()!
      for (const next of directInputs(current)) {
        if (visited.has(next.id)) continue
        visited.add(next.id)
        result.add(next.id)
        queue.push(next.id)
      }
    }
    return result
  }

  function downstreamOfAny(seedIds: readonly string[]): ReadonlySet<string> {
    const visited = new Set<string>(seedIds)
    const result = new Set<string>()
    const queue: string[] = [...seedIds]
    while (queue.length > 0) {
      const current = queue.shift()!
      for (const next of directDependents(current)) {
        if (visited.has(next.id)) continue
        visited.add(next.id)
        result.add(next.id)
        queue.push(next.id)
      }
    }
    return result
  }

  function downstreamOf(id: string): ReadonlySet<string> {
    return downstreamOfAny([id])
  }

  function downstreamImpact(id: string): DownstreamImpact<T> {
    const allIds = downstreamOf(id)
    const kpis: T[] = []
    for (const candidateId of allIds) {
      const node = byId.get(candidateId)
      if (node != null && node.kind === 'kpi') {
        kpis.push(node)
      }
    }
    kpis.sort((a, b) => a.label.localeCompare(b.label))
    return {
      kpis,
      otherCount: allIds.size - kpis.length,
      allIds,
    }
  }

  function provisionalUpstreamOf(id: string): readonly T[] {
    const upstreamIds = upstreamOf(id)
    const provisional: T[] = []
    for (const candidateId of upstreamIds) {
      const node = byId.get(candidateId)
      if (node != null && node.reviewStatus === 'provisional-pending-sme') {
        provisional.push(node)
      }
    }
    provisional.sort((a, b) => a.label.localeCompare(b.label))
    return provisional
  }

  function upstreamSourcesOf(id: string): readonly InheritedSourceBinding[] {
    const upstreamIds = upstreamOf(id)
    const byKey = new Map<string, { source: DefinitionSourceBinding; viaIds: Set<string> }>()

    for (const candidateId of upstreamIds) {
      const node = byId.get(candidateId)
      if (node?.sources == null) continue
      for (const source of node.sources) {
        const key = [
          source.origin,
          source.area,
          source.label,
          source.feedKind ?? '',
          (source.csvColumns ?? []).join(','),
          (source.apiFields ?? []).join(','),
        ].join('\0')
        const existing = byKey.get(key)
        if (existing == null) {
          byKey.set(key, { source, viaIds: new Set([candidateId]) })
        } else {
          existing.viaIds.add(candidateId)
        }
      }
    }

    return [...byKey.values()]
      .map((entry) => ({
        source: entry.source,
        viaIds: [...entry.viaIds].sort((a, b) => a.localeCompare(b)),
      }))
      .sort(
        (a, b) =>
          a.source.origin.localeCompare(b.source.origin) ||
          a.source.area.localeCompare(b.source.area) ||
          a.source.label.localeCompare(b.source.label),
      )
  }

  return {
    byId,
    directInputs,
    directDependents,
    upstreamOf,
    downstreamOf,
    downstreamOfAny,
    downstreamImpact,
    provisionalUpstreamOf,
    upstreamSourcesOf,
  }
}

/**
 * Derive a focus-set item's status badge from its KPIs' `reviewStatus`.
 * Returns `'not-yet-defined'` when `ids` is empty (or no id resolves).
 * When an item lists multiple KPIs with mixed statuses, picks the least-reviewed
 * status (`provisional-pending-sme` < `as-built` < `sme-approved`) so provisional
 * dependencies are never masked.
 */
export function deriveFocusItemBadgeStatus(
  ids: readonly string[],
  byId: ReadonlyMap<string, Pick<DefinitionGraphNode, 'reviewStatus'>>,
): FocusItemBadgeStatus {
  if (ids.length === 0) return 'not-yet-defined'
  let worst: ReviewStatus | null = null
  for (const id of ids) {
    const status = byId.get(id)?.reviewStatus
    if (status == null) continue
    if (worst == null || REVIEW_STATUS_ORDER[status] < REVIEW_STATUS_ORDER[worst]) {
      worst = status
    }
  }
  return worst ?? 'not-yet-defined'
}

/**
 * Union of confirmed KPI ids in a focus set (present in `graph.byId`) and all
 * of their transitive upstream dependencies.
 */
export function focusSetClosure<T extends DefinitionGraphNode>(
  focusSet: FocusSetLike,
  graph: DefinitionGraph<T>,
): ReadonlySet<string> {
  const result = new Set<string>()
  for (const item of focusSet.items) {
    for (const id of item.ids) {
      if (!graph.byId.has(id)) continue
      result.add(id)
      for (const upstreamId of graph.upstreamOf(id)) {
        result.add(upstreamId)
      }
    }
  }
  return result
}

/**
 * Map each definition id to its structured focus-set memberships, including
 * the derived review-status badge for each focus item.
 */
export function focusMembershipsById(
  focusSets: readonly FocusSetLike[],
  byId: ReadonlyMap<string, Pick<DefinitionGraphNode, 'reviewStatus'>>,
): ReadonlyMap<string, readonly FocusMembership[]> {
  const map = new Map<string, FocusMembership[]>()
  for (const focusSet of focusSets) {
    for (const item of focusSet.items) {
      const badgeStatus = deriveFocusItemBadgeStatus(item.ids, byId)
      for (const id of item.ids) {
        const list = map.get(id) ?? []
        list.push({
          focusSetId: focusSet.id,
          focusSetLabel: focusSet.label,
          rank: item.rank,
          itemLabel: item.label,
          badgeStatus,
          note: item.note,
        })
        map.set(id, list)
      }
    }
  }
  return map
}

/**
 * Longest same-kind input chain length per node (0 when no same-kind inputs).
 * Cycle-guarded so malformed or cyclic inputs always terminate cleanly.
 */
export function sameKindDepths(nodes: readonly DefinitionGraphNode[]): ReadonlyMap<string, number> {
  const byId = new Map<string, DefinitionGraphNode>()
  for (const node of nodes) {
    byId.set(node.id, node)
  }

  const depths = new Map<string, number>()
  const visiting = new Set<string>()

  function compute(id: string): number {
    const cached = depths.get(id)
    if (cached != null) return cached
    if (visiting.has(id)) return 0

    visiting.add(id)
    const node = byId.get(id)
    let maxDepth = 0
    if (node != null) {
      for (const inputId of node.inputs) {
        if (visiting.has(inputId)) continue
        const inputNode = byId.get(inputId)
        if (inputNode != null && inputNode.kind === node.kind) {
          maxDepth = Math.max(maxDepth, compute(inputId) + 1)
        }
      }
    }
    visiting.delete(id)
    depths.set(id, maxDepth)
    return maxDepth
  }

  for (const node of nodes) {
    compute(node.id)
  }
  return depths
}

/**
 * Order nodes within a column: active focus-set members first, then same-kind
 * dependency depth ascending, then alphabetical by label.
 */
export function orderColumnNodes<T extends DefinitionGraphNode>(
  nodes: readonly T[],
  depths: ReadonlyMap<string, number>,
  focusMemberIds: ReadonlySet<string>,
): T[] {
  return [...nodes].sort((a, b) => {
    const focusDiff = (focusMemberIds.has(a.id) ? 0 : 1) - (focusMemberIds.has(b.id) ? 0 : 1)
    if (focusDiff !== 0) return focusDiff
    const depthDiff = (depths.get(a.id) ?? 0) - (depths.get(b.id) ?? 0)
    if (depthDiff !== 0) return depthDiff
    return a.label.localeCompare(b.label)
  })
}
