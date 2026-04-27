import { HIERARCHICAL_CONTEXTS } from '@quiver/types'
import { IsNull } from 'typeorm'
import type { DataSource } from 'typeorm'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { accessAlongEdge, leastPermissive, morePermissive, rankAccess } from './crossOrgPolicy'

export type CrossOrgAccessLevel = 'full' | 'read' | 'restricted'

export type CrossOrgAccess = {
  targetOrgId: number
  targetOrgSlug: string
  accessLevel: CrossOrgAccessLevel
  relationshipContext: number
}

export class CrossOrgAccessResolver {
  private readonly pairCache = new Map<string, CrossOrgAccess[]>()

  /** Max relationship hops (edges) from principal org to target for hierarchical chains. */
  private static readonly MAX_HIERARCHICAL_DEPTH = 3

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Resolves cross-org access from `principalOrgId` to `targetOrgId` (different orgs).
   * Uses bounded BFS (depth ≤ {@link CrossOrgAccessResolver.MAX_HIERARCHICAL_DEPTH}): chains of
   * hierarchical edges; non-hierarchical edges (partner/vendor) are only allowed as the first hop.
   * When multiple paths exist, returns the most permissive effective grant as a single entry.
   */
  async resolveAccess(
    principalOrgId: number,
    targetOrgId: number,
    opts: { isAdmin: boolean; isPlatformAdmin: boolean },
  ): Promise<CrossOrgAccess[]> {
    if (principalOrgId === targetOrgId) {
      return []
    }

    if (opts.isPlatformAdmin) {
      return this.platformGrant(targetOrgId)
    }

    const key = `${principalOrgId}\0${targetOrgId}\0${opts.isAdmin ? 1 : 0}`
    const hit = this.pairCache.get(key)
    if (hit) {
      return hit
    }

    const orgRepo = this.dataSource.getRepository(Org)
    const relRepo = this.dataSource.getRepository(OrgRelationship)
    const targetOrg = await orgRepo.findOne({ where: { id: targetOrgId, deactivatedAt: IsNull() } })
    if (targetOrg == null) {
      this.pairCache.set(key, [])
      return []
    }

    type QueueState = {
      org: number
      depth: number
      acc: CrossOrgAccessLevel | null
      /** True once the path used a non-hierarchical edge (partner/vendor); no further hops. */
      anyNonHierarchical: boolean
    }

    const queue: QueueState[] = [
      { org: principalOrgId, depth: 0, acc: null, anyNonHierarchical: false },
    ]
    /** Best cumulative access seen when entering an org (most permissive wins for exploration). */
    const bestAccByOrg = new Map<number, CrossOrgAccessLevel>()

    let bestLevel: CrossOrgAccessLevel | null = null
    let bestContext = 0

    while (queue.length > 0) {
      const state = queue.shift()!
      if (state.anyNonHierarchical) {
        continue
      }

      const incident = await relRepo.find({
        where: [
          { sourceOrgId: state.org, deactivatedAt: IsNull() },
          { targetOrgId: state.org, deactivatedAt: IsNull() },
        ],
      })

      for (const r of incident) {
        const next = r.sourceOrgId === state.org ? r.targetOrgId : r.sourceOrgId

        const hop = accessAlongEdge(
          state.org,
          next,
          r.sourceOrgId,
          r.targetOrgId,
          r.context,
          r.isHipaaBa,
          opts.isAdmin,
        )
        if (hop == null) {
          continue
        }

        const cumulative = state.acc == null ? hop : leastPermissive(state.acc, hop)
        const nextNonHierarchical =
          state.anyNonHierarchical || !HIERARCHICAL_CONTEXTS.has(r.context)

        if (next === targetOrgId) {
          if (bestLevel == null || rankAccess(cumulative) > rankAccess(bestLevel)) {
            bestLevel = cumulative
            bestContext = r.context
          } else if (bestLevel != null && rankAccess(cumulative) === rankAccess(bestLevel)) {
            bestLevel = morePermissive(bestLevel, cumulative)
            bestContext = r.context
          }
          continue
        }

        if (nextNonHierarchical) {
          continue
        }

        if (state.depth + 1 > CrossOrgAccessResolver.MAX_HIERARCHICAL_DEPTH) {
          continue
        }

        const prev = bestAccByOrg.get(next)
        if (prev != null && rankAccess(prev) >= rankAccess(cumulative)) {
          continue
        }
        bestAccByOrg.set(next, cumulative)
        queue.push({
          org: next,
          depth: state.depth + 1,
          acc: cumulative,
          anyNonHierarchical: nextNonHierarchical,
        })
      }
    }

    if (bestLevel == null) {
      this.pairCache.set(key, [])
      return []
    }

    const out: CrossOrgAccess[] = [
      {
        targetOrgId,
        targetOrgSlug: targetOrg.slug,
        accessLevel: bestLevel,
        relationshipContext: bestContext,
      },
    ]
    this.pairCache.set(key, out)
    return out
  }

  private async platformGrant(targetOrgId: number): Promise<CrossOrgAccess[]> {
    const orgRepo = this.dataSource.getRepository(Org)
    const o = await orgRepo.findOne({ where: { id: targetOrgId, deactivatedAt: IsNull() } })
    if (o == null) {
      return []
    }
    return [
      {
        targetOrgId,
        targetOrgSlug: o.slug,
        accessLevel: 'full',
        relationshipContext: -1,
      },
    ]
  }

  async canAccessOrg(
    principalOrgId: number,
    targetOrgId: number,
    opts: { isAdmin: boolean; isPlatformAdmin: boolean },
  ): Promise<boolean> {
    if (opts.isPlatformAdmin) {
      return true
    }
    if (principalOrgId === targetOrgId) {
      return true
    }
    const grants = await this.resolveAccess(principalOrgId, targetOrgId, opts)
    return grants.length > 0
  }
}
