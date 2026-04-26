import { IsNull } from 'typeorm'
import type { DataSource } from 'typeorm'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { accessAlongEdge, morePermissive } from './crossOrgPolicy'

export type CrossOrgAccessLevel = 'full' | 'read' | 'restricted'

export type CrossOrgAccess = {
  targetOrgId: number
  targetOrgSlug: string
  accessLevel: CrossOrgAccessLevel
  relationshipContext: number
}

export class CrossOrgAccessResolver {
  private readonly pairCache = new Map<string, CrossOrgAccess[]>()

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Resolves direct relationship edges from `principalOrgId` to `targetOrgId` (different orgs).
   * When multiple relationship rows connect the two orgs, returns the most permissive grant
   * as a single `CrossOrgAccess` entry.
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

    const relRepo = this.dataSource.getRepository(OrgRelationship)
    const direct = await relRepo.find({
      where: [
        { sourceOrgId: principalOrgId, targetOrgId, deactivatedAt: IsNull() },
        { sourceOrgId: targetOrgId, targetOrgId: principalOrgId, deactivatedAt: IsNull() },
      ],
    })

    const orgRepo = this.dataSource.getRepository(Org)
    const targetOrg = await orgRepo.findOne({ where: { id: targetOrgId, deactivatedAt: IsNull() } })
    if (targetOrg == null) {
      this.pairCache.set(key, [])
      return []
    }

    if (direct.length === 0) {
      this.pairCache.set(key, [])
      return []
    }

    let best: CrossOrgAccessLevel | null = null
    let bestContext = 0
    for (const r of direct) {
      const level = accessAlongEdge(
        principalOrgId,
        targetOrgId,
        r.sourceOrgId,
        r.targetOrgId,
        r.context,
        r.isHipaaBa,
        opts.isAdmin,
      )
      if (level == null) {
        continue
      }
      if (best == null) {
        best = level
        bestContext = r.context
      } else {
        const merged = morePermissive(best, level)
        if (merged !== best) {
          bestContext = r.context
        }
        best = merged
      }
    }

    if (best == null) {
      this.pairCache.set(key, [])
      return []
    }

    const out: CrossOrgAccess[] = [
      {
        targetOrgId,
        targetOrgSlug: targetOrg.slug,
        accessLevel: best,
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
