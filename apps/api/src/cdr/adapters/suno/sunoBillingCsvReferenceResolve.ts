import type { EntityManager } from 'typeorm'
import { In, IsNull } from 'typeorm'
import { CdrEhrUser } from '../../../entities/CdrEhrUser'
import { Location } from '../../../entities/Location'
import { LocationEhrLink } from '../../../entities/LocationEhrLink'

function normalizeName(value: string | null | undefined): string | null {
  if (value == null) return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed.toLowerCase() : null
}

export type BillingCsvReferenceIds = {
  locationId: number | null
  staffEhrUserId: number | null
}

export type BillingCsvReferenceCache = {
  locationByName: Map<string, number>
  staffByName: Map<string, number>
}

export async function buildBillingCsvReferenceCache(
  manager: EntityManager,
  orgId: number,
  ehrSystem: number,
): Promise<BillingCsvReferenceCache> {
  const links = await manager.getRepository(LocationEhrLink).find({
    where: { orgId, ehrSystem, deactivatedAt: IsNull() },
    select: ['locationId'],
  })
  const locationIds = [...new Set(links.map((l) => l.locationId))]
  const locations =
    locationIds.length > 0
      ? await manager.getRepository(Location).find({
          where: { id: In(locationIds), deactivatedAt: IsNull() },
          select: ['id', 'name'],
        })
      : []
  const staff = await manager.getRepository(CdrEhrUser).find({
    where: { orgId, ehrSystem, deactivatedAt: IsNull() },
    select: ['id', 'fullName', 'givenName', 'familyName'],
  })

  const locationByName = new Map<string, number>()
  for (const loc of locations) {
    const key = normalizeName(loc.name)
    if (key != null && !locationByName.has(key)) {
      locationByName.set(key, loc.id)
    }
  }

  const staffByName = new Map<string, number>()
  for (const user of staff) {
    const full =
      normalizeName(user.fullName) ??
      normalizeName([user.givenName, user.familyName].filter(Boolean).join(' '))
    if (full != null && !staffByName.has(full)) {
      staffByName.set(full, user.id)
    }
  }

  return { locationByName, staffByName }
}

export function resolveBillingCsvReferenceIds(
  cache: BillingCsvReferenceCache,
  clinic: string | null,
  staff: string | null,
): BillingCsvReferenceIds {
  const clinicKey = normalizeName(clinic)
  const staffKey = normalizeName(staff)
  return {
    locationId: clinicKey != null ? (cache.locationByName.get(clinicKey) ?? null) : null,
    staffEhrUserId: staffKey != null ? (cache.staffByName.get(staffKey) ?? null) : null,
  }
}
