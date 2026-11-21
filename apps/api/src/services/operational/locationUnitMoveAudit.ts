import type { EntityManager } from 'typeorm'
import { In } from 'typeorm'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { OperatingUnitMemberLocation } from '../../entities/OperatingUnitMemberLocation'

export type LocationUnitMoveFields = {
  operatingUnit: { from: string | null; to: string | null }
  removedGroupUnitSlugs: string[]
}

async function unitSlug(em: EntityManager, id: number | null): Promise<string | null> {
  if (id == null) return null
  const unit = await em.getRepository(OperatingUnit).findOne({
    where: { id },
    select: ['id', 'slug'],
  })
  return unit?.slug ?? null
}

/**
 * Before/after slugs for a location unit change. `from` includes a unit that
 * has since been deactivated. Group slugs are the direct memberships the
 * caller is about to delete, so call this before that delete.
 */
export async function locationUnitMoveFields(
  em: EntityManager,
  input: {
    locationIds: readonly number[]
    previousUnitId: number | null
    nextUnitId: number | null
  },
): Promise<LocationUnitMoveFields> {
  const [from, to] = await Promise.all([
    unitSlug(em, input.previousUnitId),
    unitSlug(em, input.nextUnitId),
  ])
  const locationIds = [...new Set(input.locationIds)]
  if (input.nextUnitId == null || locationIds.length === 0) {
    return { operatingUnit: { from, to }, removedGroupUnitSlugs: [] }
  }
  const links = await em.getRepository(OperatingUnitMemberLocation).find({
    where: { locationId: In(locationIds) },
    select: ['groupUnitId', 'locationId'],
  })
  const groupIds = [...new Set(links.map((link) => link.groupUnitId))]
  if (groupIds.length === 0) {
    return { operatingUnit: { from, to }, removedGroupUnitSlugs: [] }
  }
  const groups = await em.getRepository(OperatingUnit).find({
    where: { id: In(groupIds) },
    select: ['id', 'slug'],
  })
  return {
    operatingUnit: { from, to },
    removedGroupUnitSlugs: [...new Set(groups.map((group) => group.slug))].sort(),
  }
}
