import type { EntityManager } from 'typeorm'
import { LocationEhrLink } from '../../entities/LocationEhrLink'

/**
 * Resolve the CDR-facing Location for one vendor clinic id.
 * Prefer `is_cdr_primary`; if none (partial migrate), oldest `created_at` then `id`.
 * Zero links → null. Never an arbitrary `findOne`.
 */
export async function findCdrPrimaryLocationLink(
  manager: Pick<EntityManager, 'getRepository'>,
  orgId: number,
  ehrSystem: number,
  ehrId: string,
): Promise<LocationEhrLink | null> {
  const links = await manager.getRepository(LocationEhrLink).find({
    where: { orgId, ehrSystem, ehrId: String(ehrId) },
  })
  return pickCdrPrimaryLocationLink(links)
}

/** Pure pick used by harvest and tests. */
export function pickCdrPrimaryLocationLink(links: LocationEhrLink[]): LocationEhrLink | null {
  if (links.length === 0) return null
  const primaries = links.filter((l) => l.isCdrPrimary === true)
  const pool = primaries.length > 0 ? primaries : links
  const sorted = [...pool].sort((a, b) => {
    const aAt = a.createdAt instanceof Date ? a.createdAt.getTime() : 0
    const bAt = b.createdAt instanceof Date ? b.createdAt.getTime() : 0
    if (aAt !== bAt) return aAt - bAt
    return (a.id ?? 0) - (b.id ?? 0)
  })
  return sorted[0] ?? null
}
