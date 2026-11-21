import { IsNull } from 'typeorm'
import type { DataSource } from 'typeorm'
import { isStakeholderContextCode } from '@quiver/types'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { accessAlongEdge, leastPermissive, morePermissive, rankAccess } from './crossOrgPolicy'

/** Higher than every real access rank, so the unconstrained start dominates a return to it. */
const UNCONSTRAINED_RANK = 4

type AccessFrontier = { sh: number; noSh: number }

function emptyFrontier(): AccessFrontier {
  return { sh: Number.NEGATIVE_INFINITY, noSh: Number.NEGATIVE_INFINITY }
}

/** A non-stakeholder state at rank `r` dominates every state of rank `≤ r`. */
function stateDominated(
  front: AccessFrontier | undefined,
  stakeholder: boolean,
  rank: number,
): boolean {
  if (front == null) return false
  if (front.noSh >= rank) return true
  return stakeholder && front.sh >= rank
}

function noteFrontier(
  fronts: Map<number, AccessFrontier>,
  org: number,
  stakeholder: boolean,
  rank: number,
): void {
  const front = fronts.get(org) ?? emptyFrontier()
  if (stakeholder) front.sh = Math.max(front.sh, rank)
  else front.noSh = Math.max(front.noSh, rank)
  fronts.set(org, front)
}

export type CrossOrgAccessLevel = 'full' | 'read' | 'restricted'

export type CrossOrgAccess = {
  targetOrgId: number
  targetOrgSlug: string
  accessLevel: CrossOrgAccessLevel
  relationshipContext: number
  /** False when every granting path includes at least one stakeholder edge. */
  canAccessPhi: boolean
  /**
   * Complement of `canAccessPhi`. True when every completed path crossed a
   * stakeholder edge. Stored on its own so the write rule does not read the
   * PHI bit. The walk sets both from one flag.
   */
  stakeholderOnly: boolean
}

export class CrossOrgAccessResolver {
  private readonly pairCache = new Map<string, CrossOrgAccess[]>()

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Resolves cross-org access from `principalOrgId` to `targetOrgId` (different orgs).
   * The walk has no hop cap. An org is expanded again when a strictly better
   * (rank, stakeholder-flag) state reaches it, and it is not expanded twice
   * for the same or a dominated state. The visited guard is keyed on that
   * state, so a cycle terminates. Each org is expanded at most once per rank
   * and stakeholder state.
   *
   * Returns a single grant: the best `accessLevel` found over any completed path, and
   * `canAccessPhi` is true when any completed path avoids a stakeholder edge.
   * `stakeholderOnly` is the complement of that one flag. The write rule reads
   * the flag and does not read the PHI bit.
   *
   * BFS pruning is Pareto over `(cumulative rank, pathContainsStakeholder)`: a
   * non-stakeholder path with rank `r` dominates any path of rank `≤ r`; a stakeholder
   * path with rank `r` only dominates other stakeholder paths of rank `≤ r`.
   * Two arrivals still waiting for the same org are folded into one queue entry.
   * The access level is the more permissive of the two, and the stakeholder flag
   * stays set only when both arrivals are stakeholder paths. The grant recorded
   * for a target is still the rule above. The walk runs one relationship
   * query per expanded state and one org query per edge.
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
      acc: CrossOrgAccessLevel | null
      pathContainsStakeholder: boolean
    }

    const queue: QueueState[] = [{ org: principalOrgId, acc: null, pathContainsStakeholder: false }]
    const pending = new Map<number, QueueState>()
    const seen = new Map<number, AccessFrontier>()
    const expanded = new Map<number, AccessFrontier>()

    let bestLevel: CrossOrgAccessLevel | null = null
    let bestContext = 0
    let bestCanAccessPhi = false

    const stateRank = (acc: CrossOrgAccessLevel | null): number =>
      acc == null ? UNCONSTRAINED_RANK : rankAccess(acc)

    while (queue.length > 0) {
      const state = queue.shift()!
      pending.delete(state.org)
      const rank = stateRank(state.acc)
      if (stateDominated(expanded.get(state.org), state.pathContainsStakeholder, rank)) continue
      noteFrontier(expanded, state.org, state.pathContainsStakeholder, rank)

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

        const nextOrg = await orgRepo.findOne({ where: { id: next, deactivatedAt: IsNull() } })
        if (nextOrg == null) {
          continue
        }

        if (
          stateDominated(expanded.get(next), pathHasStakeholder, cumRank) ||
          stateDominated(seen.get(next), pathHasStakeholder, cumRank)
        ) {
          continue
        }
        noteFrontier(seen, next, pathHasStakeholder, cumRank)
        const queued = pending.get(next)
        if (queued != null) {
          queued.acc = queued.acc == null ? cumulative : morePermissive(queued.acc, cumulative)
          queued.pathContainsStakeholder = queued.pathContainsStakeholder && pathHasStakeholder
          continue
        }
        const nextState: QueueState = {
          org: next,
          acc: cumulative,
          pathContainsStakeholder: pathHasStakeholder,
        }
        pending.set(next, nextState)
        queue.push(nextState)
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
        stakeholderOnly: !bestCanAccessPhi,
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
        stakeholderOnly: false,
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
