import { In, IsNull, type DataSource } from 'typeorm'
import { HIERARCHICAL_CONTEXTS, isPracticeOrgTypeCode } from '@quiver/types'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { ORG_NETWORK_MAX_DEPTH } from '../orgNetwork/orgNetworkService'

export type PracticeOrgRollup = {
  orgIds: number[]
  orgSlugs: string[]
}

export class VcpOrgRollupService {
  constructor(private readonly dataSource: DataSource) {}

  async resolvePracticeOrgs(focusOrgId: number): Promise<PracticeOrgRollup> {
    const orgRepo = this.dataSource.getRepository(Org)
    const focusOrg = await orgRepo.findOne({
      where: { id: focusOrgId, deactivatedAt: IsNull() },
    })
    if (focusOrg == null) {
      return { orgIds: [], orgSlugs: [] }
    }

    if (isPracticeOrgTypeCode(focusOrg.type)) {
      return { orgIds: [focusOrg.id], orgSlugs: [focusOrg.slug] }
    }

    // QVR-116 (PR 70) is still open and is not on this branch. Its rewrite walks
    // collectDownwardPractices, which already skips a deactivated target. This
    // BFS is the traversal that ships until that pull request lands. Whichever
    // of PR 70 and this change merges second keeps PR 70's file and its callers
    // unchanged and drops this BFS. No hybrid.
    const relRepo = this.dataSource.getRepository(OrgRelationship)
    const allRels = await relRepo.find({ where: { deactivatedAt: IsNull() }, order: { id: 'ASC' } })
    const hierarchicalRels = allRels.filter((r) => HIERARCHICAL_CONTEXTS.has(r.context))

    const visitedOrgIds = new Set<number>([focusOrg.id])
    let frontier = new Set<number>([focusOrg.id])

    for (let d = 0; d < ORG_NETWORK_MAX_DEPTH && frontier.size > 0; d++) {
      const candidates = new Set<number>()
      for (const rel of hierarchicalRels) {
        for (const orgId of frontier) {
          let neighbor: number | null = null
          if (rel.sourceOrgId === orgId) {
            neighbor = rel.targetOrgId
          } else if (rel.targetOrgId === orgId) {
            neighbor = rel.sourceOrgId
          }
          if (neighbor == null || visitedOrgIds.has(neighbor)) {
            continue
          }
          candidates.add(neighbor)
        }
      }
      const nextFrontier = new Set<number>()
      if (candidates.size > 0) {
        const activeNeighbors = await orgRepo.find({
          where: { id: In([...candidates]), deactivatedAt: IsNull() },
          select: ['id', 'deactivatedAt'],
        })
        for (const org of activeNeighbors) {
          if (org.deactivatedAt != null || visitedOrgIds.has(org.id)) {
            continue
          }
          visitedOrgIds.add(org.id)
          nextFrontier.add(org.id)
        }
      }
      frontier = nextFrontier
    }

    const orgs = await orgRepo.find({
      where: { id: In([...visitedOrgIds]), deactivatedAt: IsNull() },
      order: { id: 'ASC' },
    })

    const practiceOrgs = orgs.filter((o) => isPracticeOrgTypeCode(o.type))
    return {
      orgIds: practiceOrgs.map((o) => o.id),
      orgSlugs: practiceOrgs.map((o) => o.slug),
    }
  }
}

export function createVcpOrgRollupService(dataSource: DataSource): VcpOrgRollupService {
  return new VcpOrgRollupService(dataSource)
}
