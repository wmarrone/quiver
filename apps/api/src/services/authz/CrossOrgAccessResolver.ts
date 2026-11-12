import { IsNull } from 'typeorm'
import type { DataSource } from 'typeorm'
import { isStakeholderContextCode } from '@quiver/types'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { accessAlongEdge, leastPermissive, morePermissive, rankAccess } from './crossOrgPolicy'

export type CrossOrgAccessLevel = 'full' | 'read' | 'restricted'

export type CrossOrgAccess = {
  targetOrgId: number
  targetOrgSlug: string
  accessLevel: CrossOrgAccessLevel
  relationshipContext: number
  /** False when every granting path includes at least one stakeholder edge. */
  canAccessPhi: boolean
}

export class CrossOrgAccessResolver {
  private readonly pairCache = new Map<string, CrossOrgAccess[]>()

  /**
   * Grant-walk ceiling. A target reached from a node at this depth is still granted.
   * The financial tree is uncapped and is merged beside this walk, so a practice the
   * tree contains past the ceiling is still admitted. The tree does not walk
   * support-service edges, so those paths are grant-only and this ceiling still
   * denies a covered practice the walk cannot reach. IWMS reads use the same
   * merged admission, so that practice is not listed and cannot be written.
   */
  private static readonly MAX_HIERARCHICAL_DEPTH = 5

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Resolves cross-org access from `principalOrgId` to `targetOrgId` (different orgs).
   * Uses bounded BFS (depth ≤ {@link CrossOrgAccessResolver.MAX_HIERARCHICAL_DEPTH}).
   *
   * Returns a single grant: the best `accessLevel` found over any completed path, and
   * `canAccessPhi = true` iff at least one completed path avoids stakeholder edges
   * (OR across **all** completed paths, regardless of rank).
   *
   * BFS pruning is Pareto over `(cumulative rank, pathContainsStakeholder)`: a
   * non-stakeholder path with rank `r` dominates any path of rank `≤ r`; a stakeholder
   * path with rank `r` only dominates other stakeholder paths of rank `≤ r`.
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
      pathContainsStakeholder: boolean
    }

    /** Best rank seen for each org keyed by stakeholder-state (`sh` = path contained stakeholder). */
    type Frontier = { sh: number; noSh: number }

    const queue: QueueState[] = [
      { org: principalOrgId, depth: 0, acc: null, pathContainsStakeholder: false },
    ]
    const bestAccByOrg = new Map<number, Frontier>()

    let bestLevel: CrossOrgAccessLevel | null = null
    let bestContext = 0
    let bestCanAccessPhi = false

    while (queue.length > 0) {
      const state = queue.shift()!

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
        const pathHasStakeholder =
          state.pathContainsStakeholder || isStakeholderContextCode(r.context)
        const cumRank = rankAccess(cumulative)

        if (next === targetOrgId) {
          if (bestLevel == null || cumRank > rankAccess(bestLevel)) {
            bestLevel = cumulative
            bestContext = r.context
          } else if (cumRank === rankAccess(bestLevel)) {
            bestLevel = morePermissive(bestLevel, cumulative)
            bestContext = r.context
          }
          if (!pathHasStakeholder) {
            bestCanAccessPhi = true
          }
          continue
        }

        if (state.depth + 1 > CrossOrgAccessResolver.MAX_HIERARCHICAL_DEPTH) {
          continue
        }

        const nextOrg = await orgRepo.findOne({ where: { id: next, deactivatedAt: IsNull() } })
        if (nextOrg == null) {
          continue
        }

        const front = bestAccByOrg.get(next) ?? { sh: 0, noSh: 0 }
        // A non-stakeholder path at rank ≥ cumRank dominates any incoming path at cumRank.
        if (front.noSh >= cumRank) {
          continue
        }
        // For stakeholder incoming, a previously-seen stakeholder path at rank ≥ cumRank also dominates.
        if (pathHasStakeholder && front.sh >= cumRank) {
          continue
        }
        if (pathHasStakeholder) {
          front.sh = cumRank
        } else {
          front.noSh = cumRank
        }
        bestAccByOrg.set(next, front)
        queue.push({
          org: next,
          depth: state.depth + 1,
          acc: cumulative,
          pathContainsStakeholder: pathHasStakeholder,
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
        canAccessPhi: bestCanAccessPhi,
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
        canAccessPhi: true,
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
