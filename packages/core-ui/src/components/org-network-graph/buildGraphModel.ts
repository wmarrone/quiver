import {
  RELATIONSHIP_CONTEXT_BY_CODE,
  RELATIONSHIP_CONTEXT_BY_KEY,
  RELATIONSHIP_CONTEXTS,
  isStakeholderContextCode,
  type OrgNetworkAccessEntry,
  type OrgRelationshipResponse,
  type OrgResponse,
} from '@quiver/types'
import type { Edge, Node } from '@xyflow/react'
import type { OrgNetworkEdgeData, OrgNetworkHighlightCycle, OrgNetworkNodeData } from './types.js'

export function defaultContextKeys(): string[] {
  return RELATIONSHIP_CONTEXTS.map((c) => c.key)
}

export function filterGraphData(
  orgs: OrgResponse[],
  relationships: OrgRelationshipResponse[],
  opts: {
    contexts: string[]
    hideDeactivated: boolean
    hipaaBaOnly: boolean
  },
): { orgs: OrgResponse[]; relationships: OrgRelationshipResponse[] } {
  const contextCodes = new Set(
    opts.contexts.map((k) => RELATIONSHIP_CONTEXT_BY_KEY.get(k)?.code).filter((c) => c != null),
  )
  let rels = relationships.filter((r) => {
    if (contextCodes.size > 0 && !contextCodes.has(r.context)) {
      return false
    }
    if (opts.hipaaBaOnly && !r.isHipaaBa) {
      return false
    }
    return true
  })

  // Keep every org from the API payload (including orphans with no incident edges).
  let filteredOrgs = orgs
  if (opts.hideDeactivated) {
    filteredOrgs = filteredOrgs.filter((o) => o.deactivatedAt == null)
    const activeIds = new Set(filteredOrgs.map((o) => o.id))
    rels = rels.filter((r) => activeIds.has(r.sourceOrgId) && activeIds.has(r.targetOrgId))
  }
  return { orgs: filteredOrgs, relationships: rels }
}

export function buildFlowElements(
  orgs: OrgResponse[],
  relationships: OrgRelationshipResponse[],
  opts: {
    focusOrgSlug?: string
    detailOrgSlug?: string
    perspectiveOrgSlug?: string
    accessByOrgSlug?: Record<string, OrgNetworkAccessEntry>
    highlightCycle?: OrgNetworkHighlightCycle
    positions: Map<string, { x: number; y: number }>
  },
): { nodes: Node[]; edges: Edge[]; orgById: Map<number, OrgResponse> } {
  const orgById = new Map(orgs.map((o) => [o.id, o]))
  const perspectiveId =
    opts.perspectiveOrgSlug != null
      ? orgs.find((o) => o.slug === opts.perspectiveOrgSlug)?.id
      : null

  const nodes: Node[] = orgs.map((org) => {
    const pos = opts.positions.get(org.slug) ?? { x: 0, y: 0 }
    return {
      id: org.slug,
      type: 'orgNetwork',
      position: pos,
      data: {
        org,
        isFocused: opts.focusOrgSlug === org.slug,
        isDetailOpen: opts.detailOrgSlug === org.slug,
        access: opts.accessByOrgSlug?.[org.slug],
      } satisfies OrgNetworkNodeData,
    }
  })

  const cycle = opts.highlightCycle
  const edges: Edge[] = []
  for (const rel of relationships) {
    const src = orgById.get(rel.sourceOrgId)
    const tgt = orgById.get(rel.targetOrgId)
    if (src == null || tgt == null) {
      continue
    }
    const ctx = RELATIONSHIP_CONTEXT_BY_CODE.get(rel.context)
    const contextKey = ctx?.key ?? 'portfolio'
    let access: OrgNetworkAccessEntry | undefined
    if (perspectiveId != null && opts.accessByOrgSlug != null) {
      const other =
        rel.sourceOrgId === perspectiveId ? tgt : rel.targetOrgId === perspectiveId ? src : null
      if (other != null) {
        access = opts.accessByOrgSlug[other.slug]
      }
    }
    const isCycleHighlight =
      cycle != null &&
      rel.context === RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code &&
      ((rel.sourceOrgId === cycle.sourceOrgId && rel.targetOrgId === cycle.targetOrgId) ||
        (rel.sourceOrgId === cycle.targetOrgId && rel.targetOrgId === cycle.sourceOrgId))

    edges.push({
      id: rel.slug,
      source: src.slug,
      target: tgt.slug,
      type: 'orgNetwork',
      animated: false,
      data: {
        relationship: rel,
        contextKey,
        contextName: ctx?.name ?? contextKey,
        isStakeholder: isStakeholderContextCode(rel.context),
        access,
        isCycleHighlight,
      } satisfies OrgNetworkEdgeData,
    })
  }

  return { nodes, edges, orgById }
}
