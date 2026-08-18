import { In, IsNull, type DataSource, type EntityManager } from 'typeorm'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { OperatingUnitMemberLocation } from '../../entities/OperatingUnitMemberLocation'
import { OperatingUnitMemberUnit } from '../../entities/OperatingUnitMemberUnit'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { resolveOpsScopeOrgIds } from './resolveOpsScope'

type Db = DataSource | EntityManager

const PORTFOLIO_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const MAX_DEPTH = 5

export type GroupMembershipPruneCounts = {
  removedUnits: number
  removedLocations: number
}

/** Practice-group orgs at or above `orgId` via reverse portfolio/holding edges. */
async function upstreamPracticeGroupOrgIds(db: Db, orgId: number): Promise<number[]> {
  const relRepo = db.getRepository(OrgRelationship)
  const orgRepo = db.getRepository(Org)
  const visited = new Set<number>([orgId])
  const queue: Array<{ orgId: number; depth: number }> = [{ orgId, depth: 0 }]
  const groupIds: number[] = []

  while (queue.length > 0) {
    const { orgId: current, depth } = queue.shift()!
    if (depth >= MAX_DEPTH) continue

    const edges = await relRepo.find({
      where: [
        { targetOrgId: current, context: PORTFOLIO_CONTEXT_CODE, deactivatedAt: IsNull() },
        { targetOrgId: current, context: HOLDING_CONTEXT_CODE, deactivatedAt: IsNull() },
      ],
    })

    for (const edge of edges) {
      const nextId = edge.sourceOrgId
      if (visited.has(nextId)) continue
      visited.add(nextId)

      const next = await orgRepo.findOne({
        where: { id: nextId, deactivatedAt: IsNull() },
        select: ['id', 'isPracticeGroup'],
      })
      if (next == null) continue
      if (next.isPracticeGroup) {
        groupIds.push(next.id)
      }
      queue.push({ orgId: next.id, depth: depth + 1 })
    }
  }

  return [...new Set(groupIds)]
}

/**
 * For each active group unit owned by `groupOrgId`, drop members whose owning org
 * is no longer in the group's operational scope.
 */
export async function pruneGroupMembershipsForOrg(
  db: Db,
  groupOrgId: number,
): Promise<GroupMembershipPruneCounts> {
  const counts: GroupMembershipPruneCounts = { removedUnits: 0, removedLocations: 0 }
  const org = await db.getRepository(Org).findOne({
    where: { id: groupOrgId, deactivatedAt: IsNull() },
    select: ['id', 'isPracticeGroup'],
  })
  if (org?.isPracticeGroup !== true) {
    return counts
  }

  const groupUnits = await db.getRepository(OperatingUnit).find({
    where: { orgId: groupOrgId, deactivatedAt: IsNull() },
    select: ['id'],
  })
  if (groupUnits.length === 0) return counts

  const scopeOrgIds = await resolveOpsScopeOrgIds(db, groupOrgId)
  const practiceIds = new Set(scopeOrgIds.filter((id) => id !== groupOrgId))
  const groupUnitIds = groupUnits.map((u) => u.id)

  const leafLinks = await db.getRepository(OperatingUnitMemberUnit).find({
    where: { groupUnitId: In(groupUnitIds) },
  })
  if (leafLinks.length > 0) {
    const leafIds = [...new Set(leafLinks.map((l) => l.leafUnitId))]
    const leaves = await db.getRepository(OperatingUnit).find({
      where: { id: In(leafIds) },
      select: ['id', 'orgId'],
    })
    const leafOrg = new Map(leaves.map((u) => [u.id, u.orgId]))
    const staleLeafIds = leafLinks
      .filter((l) => {
        const owner = leafOrg.get(l.leafUnitId)
        return owner == null || !practiceIds.has(owner)
      })
      .map((l) => l.leafUnitId)
    if (staleLeafIds.length > 0) {
      const result = await db.getRepository(OperatingUnitMemberUnit).delete({
        leafUnitId: In([...new Set(staleLeafIds)]),
      })
      counts.removedUnits = result.affected ?? staleLeafIds.length
    }
  }

  const locLinks = await db.getRepository(OperatingUnitMemberLocation).find({
    where: { groupUnitId: In(groupUnitIds) },
  })
  if (locLinks.length > 0) {
    const locIds = [...new Set(locLinks.map((l) => l.locationId))]
    const locs = await db.getRepository(Location).find({
      where: { id: In(locIds) },
      select: ['id', 'orgId'],
    })
    const locOrg = new Map(locs.map((l) => [l.id, l.orgId]))
    const staleLocIds = locLinks
      .filter((l) => {
        const owner = locOrg.get(l.locationId)
        return owner == null || !practiceIds.has(owner)
      })
      .map((l) => l.locationId)
    if (staleLocIds.length > 0) {
      const result = await db.getRepository(OperatingUnitMemberLocation).delete({
        locationId: In([...new Set(staleLocIds)]),
      })
      counts.removedLocations = result.affected ?? staleLocIds.length
    }
  }

  return counts
}

/** Prune every practice group that could have reached `orgId` before the change. */
export async function pruneGroupMembershipsReachedThrough(
  db: Db,
  orgId: number,
  opts: { includeSelf: boolean },
): Promise<GroupMembershipPruneCounts> {
  const groupIds = await upstreamPracticeGroupOrgIds(db, orgId)
  if (opts.includeSelf) {
    const self = await db.getRepository(Org).findOne({
      where: { id: orgId, deactivatedAt: IsNull() },
      select: ['id', 'isPracticeGroup'],
    })
    if (self?.isPracticeGroup === true && !groupIds.includes(orgId)) {
      groupIds.push(orgId)
    }
  }

  const totals: GroupMembershipPruneCounts = { removedUnits: 0, removedLocations: 0 }
  for (const groupOrgId of groupIds) {
    const part = await pruneGroupMembershipsForOrg(db, groupOrgId)
    totals.removedUnits += part.removedUnits
    totals.removedLocations += part.removedLocations
  }
  return totals
}
