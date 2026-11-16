import { In, IsNull, type DataSource, type EntityManager } from 'typeorm'
import { isPracticeOrgTypeCode, type OperatingUnitKind } from '@quiver/types'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { OperatingUnitMemberLocation } from '../../entities/OperatingUnitMemberLocation'
import { OperatingUnitMemberUnit } from '../../entities/OperatingUnitMemberUnit'
import { Org } from '../../entities/Org'
import { resolveOpsScopeOrgIds } from './resolveOpsScope'

type Db = DataSource | EntityManager

export async function isGroupOperatingUnit(db: Db, unit: OperatingUnit): Promise<boolean> {
  const org = await db.getRepository(Org).findOne({
    where: { id: unit.orgId, deactivatedAt: IsNull() },
    select: ['id', 'isPracticeGroup'],
  })
  return org?.isPracticeGroup === true
}

export async function operatingUnitKindOf(db: Db, unit: OperatingUnit): Promise<OperatingUnitKind> {
  return (await isGroupOperatingUnit(db, unit)) ? 'group' : 'leaf'
}

export async function memberLeafUnitIdsFor(
  db: Db,
  groupUnitIds: readonly number[],
): Promise<Map<number, number[]>> {
  const ids = [...new Set(groupUnitIds)]
  const out = new Map<number, number[]>()
  for (const id of ids) out.set(id, [])
  if (ids.length === 0) return out

  const rows = await db.getRepository(OperatingUnitMemberUnit).find({
    where: { groupUnitId: In(ids) },
    select: ['groupUnitId', 'leafUnitId'],
  })
  const leafIds = [...new Set(rows.map((r) => r.leafUnitId))]
  if (leafIds.length === 0) return out

  const live = await db.getRepository(OperatingUnit).find({
    where: { id: In(leafIds), deactivatedAt: IsNull() },
    select: ['id'],
  })
  const liveSet = new Set(live.map((u) => u.id))
  for (const row of rows) {
    if (!liveSet.has(row.leafUnitId)) continue
    out.get(row.groupUnitId)!.push(row.leafUnitId)
  }
  return out
}

export async function memberLeafUnitIds(db: Db, groupUnitId: number): Promise<number[]> {
  const map = await memberLeafUnitIdsFor(db, [groupUnitId])
  return map.get(groupUnitId) ?? []
}

export async function expandOperatingUnitsToLocationIds(
  db: Db,
  unitIds: readonly number[],
  opts?: { includeDeactivatedLocations?: boolean },
): Promise<number[]> {
  const ids = [...new Set(unitIds)]
  if (ids.length === 0) return []

  const units = await db.getRepository(OperatingUnit).find({
    where: { id: In(ids), deactivatedAt: IsNull() },
  })
  if (units.length === 0) return []

  const orgIds = [...new Set(units.map((u) => u.orgId))]
  const orgs = await db.getRepository(Org).find({
    where: { id: In(orgIds), deactivatedAt: IsNull() },
    select: ['id', 'isPracticeGroup'],
  })
  const groupByOrg = new Map(orgs.map((o) => [o.id, o.isPracticeGroup === true]))
  const groupUnits = units.filter((u) => groupByOrg.get(u.orgId) === true)
  const leafUnits = units.filter((u) => groupByOrg.get(u.orgId) !== true)
  const groupIds = groupUnits.map((u) => u.id)

  const memberLeavesByGroup =
    groupIds.length === 0 ? new Map<number, number[]>() : await memberLeafUnitIdsFor(db, groupIds)
  const memberLeafIds = [...new Set([...memberLeavesByGroup.values()].flat())]
  const leafLookupIds = [...new Set([...leafUnits.map((u) => u.id), ...memberLeafIds])]

  const locLinks =
    groupIds.length === 0
      ? []
      : await db.getRepository(OperatingUnitMemberLocation).find({
          where: { groupUnitId: In(groupIds) },
          select: ['locationId'],
        })
  const directIds = [...new Set(locLinks.map((d) => d.locationId))]

  const liveOnly = opts?.includeDeactivatedLocations !== true
  const fromLeaves =
    leafLookupIds.length === 0
      ? []
      : await db.getRepository(Location).find({
          where: {
            operatingUnitId: In(leafLookupIds),
            ...(liveOnly ? { deactivatedAt: IsNull() } : {}),
          },
          select: ['id'],
        })
  const liveDirect =
    directIds.length === 0
      ? []
      : await db.getRepository(Location).find({
          where: {
            id: In(directIds),
            ...(liveOnly ? { deactivatedAt: IsNull() } : {}),
          },
          select: ['id'],
        })
  return [...new Set([...fromLeaves.map((l) => l.id), ...liveDirect.map((l) => l.id)])]
}

export async function expandOperatingUnitToLocationIds(
  db: Db,
  unitId: number,
  opts?: { includeDeactivatedLocations?: boolean },
): Promise<number[]> {
  return expandOperatingUnitsToLocationIds(db, [unitId], opts)
}

export type GroupMembershipInput = {
  leafUnitIds: number[]
  locationIds: number[]
}

export type GroupMembershipResult =
  | { ok: true; locationIds: number[] }
  | { ok: false; message: string }

/**
 * Validate exclusive group-unit membership. Leaf units must be owned by portfolio
 * practices; direct locations must be unassigned and in those practices.
 */
export async function assertExclusiveGroupMembership(
  db: Db,
  groupUnit: OperatingUnit,
  input: GroupMembershipInput,
): Promise<GroupMembershipResult> {
  if (!(await isGroupOperatingUnit(db, groupUnit))) {
    return { ok: false, message: 'Only practice-group operating units can have members.' }
  }

  const scopeOrgIds = await resolveOpsScopeOrgIds(db, groupUnit.orgId)
  const practiceIds = scopeOrgIds.filter((id) => id !== groupUnit.orgId)
  if (practiceIds.length === 0 && (input.leafUnitIds.length > 0 || input.locationIds.length > 0)) {
    return { ok: false, message: 'Practice group has no portfolio practices to take members from.' }
  }

  const leafIds = [...new Set(input.leafUnitIds)]
  const locationIds = [...new Set(input.locationIds)]

  if (leafIds.length > 0) {
    const leaves = await db.getRepository(OperatingUnit).find({
      where: { id: In(leafIds), deactivatedAt: IsNull() },
    })
    if (leaves.length !== leafIds.length) {
      return { ok: false, message: 'Each leafUnitSlug must refer to an active operating unit.' }
    }
    for (const leaf of leaves) {
      if (leaf.orgId === groupUnit.orgId || !practiceIds.includes(leaf.orgId)) {
        return {
          ok: false,
          message: 'Each member operating unit must belong to a portfolio practice of this group.',
        }
      }
      if (await isGroupOperatingUnit(db, leaf)) {
        return { ok: false, message: 'A group unit cannot contain another group unit.' }
      }
    }
    const taken = await db.getRepository(OperatingUnitMemberUnit).find({
      where: { leafUnitId: In(leafIds) },
    })
    const conflict = taken.find((t) => t.groupUnitId !== groupUnit.id)
    if (conflict != null) {
      return { ok: false, message: 'A leaf operating unit can belong to at most one group unit.' }
    }
  }

  if (locationIds.length > 0) {
    const locs = await db.getRepository(Location).find({
      where: { id: In(locationIds), deactivatedAt: IsNull() },
    })
    if (locs.length !== locationIds.length) {
      return { ok: false, message: 'Each locationSlug must refer to an active location.' }
    }
    for (const loc of locs) {
      if (!practiceIds.includes(loc.orgId)) {
        return {
          ok: false,
          message: 'Each member location must belong to a portfolio practice of this group.',
        }
      }
      if (loc.operatingUnitId != null) {
        return {
          ok: false,
          message: 'Direct location members must be unassigned (no leaf operating unit).',
        }
      }
    }
    const takenLoc = await db.getRepository(OperatingUnitMemberLocation).find({
      where: { locationId: In(locationIds) },
    })
    const locConflict = takenLoc.find((t) => t.groupUnitId !== groupUnit.id)
    if (locConflict != null) {
      return { ok: false, message: 'A location can be a direct member of at most one group unit.' }
    }
  }

  const fromLeaves =
    leafIds.length === 0
      ? []
      : await db.getRepository(Location).find({
          where: { operatingUnitId: In(leafIds), deactivatedAt: IsNull() },
          select: ['id'],
        })
  const flattened = [...fromLeaves.map((l) => l.id), ...locationIds]
  if (new Set(flattened).size !== flattened.length) {
    return {
      ok: false,
      message: 'A location cannot join a group unit both via its leaf unit and as a direct member.',
    }
  }

  return { ok: true, locationIds: [...new Set(flattened)] }
}

export async function replaceGroupUnitMembers(
  db: EntityManager,
  groupUnitId: number,
  input: GroupMembershipInput,
): Promise<void> {
  await db.getRepository(OperatingUnitMemberUnit).delete({ groupUnitId })
  await db.getRepository(OperatingUnitMemberLocation).delete({ groupUnitId })
  for (const leafUnitId of [...new Set(input.leafUnitIds)]) {
    await db.insert(OperatingUnitMemberUnit, { groupUnitId, leafUnitId })
  }
  for (const locationId of [...new Set(input.locationIds)]) {
    await db.insert(OperatingUnitMemberLocation, { groupUnitId, locationId })
  }
}

export async function deleteGroupMembershipsForLeafUnit(
  db: EntityManager,
  leafUnitId: number,
): Promise<void> {
  await db.getRepository(OperatingUnitMemberUnit).delete({ leafUnitId })
}

/** Drop stale direct group-unit membership when a location is assigned to a leaf unit. */
export async function deleteDirectGroupMembershipsForLocations(
  db: EntityManager,
  locationIds: readonly number[],
): Promise<void> {
  const ids = [...new Set(locationIds)]
  if (ids.length === 0) return
  await db.getRepository(OperatingUnitMemberLocation).delete({ locationId: In(ids) })
}

export async function deleteGroupMembershipsForGroupUnit(
  db: EntityManager,
  groupUnitId: number,
): Promise<void> {
  await db.getRepository(OperatingUnitMemberUnit).delete({ groupUnitId })
  await db.getRepository(OperatingUnitMemberLocation).delete({ groupUnitId })
}

export type GroupUnitMembers = {
  leafUnits: Array<{
    id: number
    slug: string
    name: string
    orgId: number
  }>
  locations: Array<{
    id: number
    slug: string
    name: string
    orgId: number
  }>
}

export async function loadGroupUnitMembersFor(
  db: Db,
  groupUnitIds: readonly number[],
): Promise<Map<number, GroupUnitMembers>> {
  const ids = [...new Set(groupUnitIds)]
  const out = new Map<number, GroupUnitMembers>()
  for (const id of ids) out.set(id, { leafUnits: [], locations: [] })
  if (ids.length === 0) return out

  const leafLinks = await db.getRepository(OperatingUnitMemberUnit).find({
    where: { groupUnitId: In(ids) },
  })
  const locLinks = await db.getRepository(OperatingUnitMemberLocation).find({
    where: { groupUnitId: In(ids) },
  })
  const leafIds = [...new Set(leafLinks.map((l) => l.leafUnitId))]
  const locIds = [...new Set(locLinks.map((l) => l.locationId))]
  const leafUnits =
    leafIds.length === 0
      ? []
      : await db.getRepository(OperatingUnit).find({
          where: { id: In(leafIds), deactivatedAt: IsNull() },
          select: ['id', 'slug', 'name', 'orgId'],
        })
  const locations =
    locIds.length === 0
      ? []
      : await db.getRepository(Location).find({
          where: { id: In(locIds), deactivatedAt: IsNull() },
          select: ['id', 'slug', 'name', 'orgId'],
        })
  const leafById = new Map(leafUnits.map((u) => [u.id, u]))
  const locById = new Map(locations.map((l) => [l.id, l]))
  for (const link of leafLinks) {
    const unit = leafById.get(link.leafUnitId)
    if (unit != null) out.get(link.groupUnitId)!.leafUnits.push(unit)
  }
  for (const link of locLinks) {
    const loc = locById.get(link.locationId)
    if (loc != null) out.get(link.groupUnitId)!.locations.push(loc)
  }
  return out
}

export async function loadGroupUnitMembers(db: Db, groupUnitId: number): Promise<GroupUnitMembers> {
  const map = await loadGroupUnitMembersFor(db, [groupUnitId])
  return map.get(groupUnitId) ?? { leafUnits: [], locations: [] }
}

/** True when the org is a practice (leaf) or a practice-group Network (group). */
export function ownerCanHaveOperatingUnit(org: {
  type: number
  isPracticeGroup: boolean
}): boolean {
  return isPracticeOrgTypeCode(org.type) || org.isPracticeGroup
}
