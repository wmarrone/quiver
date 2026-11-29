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

export type GroupMembershipPruneCounts = {
  removedUnits: number
  removedLocations: number
}

/** Practice-group orgs at or above `orgId` via reverse portfolio/holding edges. */
async function upstreamPracticeGroupOrgIds(db: Db, orgId: number): Promise<number[]> {
  const relRepo = db.getRepository(OrgRelationship)
  const orgRepo = db.getRepository(Org)
  const visited = new Set<number>([orgId])
  const queue: number[] = [orgId]
  const groupIds: number[] = []

  while (queue.length > 0) {
    const current = queue.shift()!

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
      queue.push(next.id)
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

export type PrunedGroupUnitPreview = {
  groupOrgSlug: string
  groupUnitSlug: string
  leafUnitSlug: string
  leafOrgSlug: string
}

export type PrunedGroupLocationPreview = {
  groupOrgSlug: string
  groupUnitSlug: string
  locationSlug: string
  locationOrgSlug: string
}

export type GroupMembershipPrunePreview = {
  removedUnits: PrunedGroupUnitPreview[]
  removedLocations: PrunedGroupLocationPreview[]
}

/**
 * Read-only dry-run mirror of `pruneGroupMembershipsReachedThrough(db, rel.sourceOrgId, { includeSelf: true })`
 * assuming relationship edge `rel.id` has been deactivated.
 */
export async function previewGroupMembershipsPrunedByRelationshipRemoval(
  db: Db,
  rel: Pick<OrgRelationship, 'id' | 'sourceOrgId'>,
): Promise<GroupMembershipPrunePreview> {
  const groupIds = await upstreamPracticeGroupOrgIds(db, rel.sourceOrgId)
  const self = await db.getRepository(Org).findOne({
    where: { id: rel.sourceOrgId, deactivatedAt: IsNull() },
    select: ['id', 'isPracticeGroup'],
  })
  if (self?.isPracticeGroup === true && !groupIds.includes(rel.sourceOrgId)) {
    groupIds.push(rel.sourceOrgId)
  }
  groupIds.sort((a, b) => a - b)

  const removedUnits: PrunedGroupUnitPreview[] = []
  const removedLocations: PrunedGroupLocationPreview[] = []
  if (groupIds.length === 0) {
    return { removedUnits, removedLocations }
  }

  const groupOrgs = await db.getRepository(Org).find({
    where: { id: In(groupIds), deactivatedAt: IsNull() },
    select: ['id', 'slug', 'isPracticeGroup'],
  })
  const groupSlugById = new Map(groupOrgs.map((o) => [o.id, o.slug]))

  for (const groupOrgId of groupIds) {
    const groupOrgSlug = groupSlugById.get(groupOrgId)
    if (groupOrgSlug == null) continue

    const groupUnits = await db.getRepository(OperatingUnit).find({
      where: { orgId: groupOrgId, deactivatedAt: IsNull() },
      select: ['id', 'slug'],
      order: { id: 'ASC' },
    })
    if (groupUnits.length === 0) continue

    const groupUnitSlugById = new Map(groupUnits.map((u) => [u.id, u.slug]))
    const groupUnitIds = groupUnits.map((u) => u.id)
    const nextScopeOrgIds = await resolveOpsScopeOrgIds(db, groupOrgId, {
      excludeRelationshipId: rel.id,
    })
    const practiceIds = new Set(nextScopeOrgIds.filter((id) => id !== groupOrgId))

    const leafLinks = await db.getRepository(OperatingUnitMemberUnit).find({
      where: { groupUnitId: In(groupUnitIds) },
    })
    if (leafLinks.length > 0) {
      const leafIds = [...new Set(leafLinks.map((l) => l.leafUnitId))]
      const leaves = await db.getRepository(OperatingUnit).find({
        where: { id: In(leafIds) },
        select: ['id', 'slug', 'orgId'],
      })
      const leafById = new Map(leaves.map((u) => [u.id, u]))
      const leafOrgIds = [...new Set(leaves.map((u) => u.orgId))]
      const leafOrgs =
        leafOrgIds.length > 0
          ? await db.getRepository(Org).find({
              where: { id: In(leafOrgIds) },
              select: ['id', 'slug'],
            })
          : []
      const leafOrgSlugById = new Map(leafOrgs.map((o) => [o.id, o.slug]))

      for (const link of leafLinks) {
        const leaf = leafById.get(link.leafUnitId)
        if (leaf == null || !practiceIds.has(leaf.orgId)) {
          removedUnits.push({
            groupOrgSlug,
            groupUnitSlug: groupUnitSlugById.get(link.groupUnitId) ?? '',
            leafUnitSlug: leaf?.slug ?? '',
            leafOrgSlug: leaf != null ? (leafOrgSlugById.get(leaf.orgId) ?? '') : '',
          })
        }
      }
    }

    const locLinks = await db.getRepository(OperatingUnitMemberLocation).find({
      where: { groupUnitId: In(groupUnitIds) },
    })
    if (locLinks.length > 0) {
      const locIds = [...new Set(locLinks.map((l) => l.locationId))]
      const locs = await db.getRepository(Location).find({
        where: { id: In(locIds) },
        select: ['id', 'slug', 'orgId'],
      })
      const locById = new Map(locs.map((l) => [l.id, l]))
      const locOrgIds = [...new Set(locs.map((l) => l.orgId))]
      const locOrgs =
        locOrgIds.length > 0
          ? await db.getRepository(Org).find({
              where: { id: In(locOrgIds) },
              select: ['id', 'slug'],
            })
          : []
      const locOrgSlugById = new Map(locOrgs.map((o) => [o.id, o.slug]))

      for (const link of locLinks) {
        const loc = locById.get(link.locationId)
        if (loc == null || !practiceIds.has(loc.orgId)) {
          removedLocations.push({
            groupOrgSlug,
            groupUnitSlug: groupUnitSlugById.get(link.groupUnitId) ?? '',
            locationSlug: loc?.slug ?? '',
            locationOrgSlug: loc != null ? (locOrgSlugById.get(loc.orgId) ?? '') : '',
          })
        }
      }
    }
  }

  removedUnits.sort((a, b) =>
    `${a.groupOrgSlug}:${a.groupUnitSlug}:${a.leafUnitSlug}`.localeCompare(
      `${b.groupOrgSlug}:${b.groupUnitSlug}:${b.leafUnitSlug}`,
    ),
  )
  removedLocations.sort((a, b) =>
    `${a.groupOrgSlug}:${a.groupUnitSlug}:${a.locationSlug}`.localeCompare(
      `${b.groupOrgSlug}:${b.groupUnitSlug}:${b.locationSlug}`,
    ),
  )
  return { removedUnits, removedLocations }
}
