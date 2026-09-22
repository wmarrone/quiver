import type { EntityManager } from 'typeorm'
import { CdrAppointmentType } from '../../../entities/CdrAppointmentType'
import { CdrEhrUser } from '../../../entities/CdrEhrUser'
import { CdrManagedCarePlan } from '../../../entities/CdrManagedCarePlan'
import { CdrPatientPolicy } from '../../../entities/CdrPatientPolicy'
import { CdrReferralSource } from '../../../entities/CdrReferralSource'
import { CdrTag } from '../../../entities/CdrTag'
import { Location } from '../../../entities/Location'
import { LocationEhrLink } from '../../../entities/LocationEhrLink'
import { findCdrPrimaryLocationLink } from '../../../services/locations/findCdrPrimaryLocationLink'

function normalizeName(value: string | null | undefined): string | null {
  if (value == null) return null
  const trimmed = value.trim().toLowerCase()
  return trimmed.length > 0 ? trimmed : null
}

function stripTrailingCommaClause(value: string): string {
  return value.replace(/,\s*[^,]+$/, '').trim()
}

/** Index keys for one staff row. Credentials may be null; still strip `, …` from full_name. */
export function staffNameIndexKeys(user: {
  fullName: string | null
  givenName: string | null
  familyName: string | null
  credentials: string | null
}): string[] {
  const keys = new Set<string>()
  const full = normalizeName(user.fullName)
  const givenFamily = normalizeName(
    [user.givenName, user.familyName].filter((p) => p != null && p.trim().length > 0).join(' '),
  )
  if (full != null) keys.add(full)
  if (givenFamily != null) keys.add(givenFamily)
  if (full != null) {
    const cred = user.credentials?.trim()
    if (cred != null && cred.length > 0) {
      const suffix = normalizeName(cred)
      if (suffix != null && full.endsWith(`, ${suffix}`)) {
        const stripped = full.slice(0, full.length - suffix.length - 2).trim()
        if (stripped.length > 0) keys.add(stripped)
      }
    }
    const commaStripped = normalizeName(stripTrailingCommaClause(user.fullName ?? ''))
    if (commaStripped != null) keys.add(commaStripped)
  }
  return [...keys]
}

type NamedRow = { id: number; name: string; deactivatedAt: Date | null }

function indexByNamePreferActive(rows: NamedRow[]): Map<string, number> {
  const active = new Map<string, number>()
  const deactivated = new Map<string, number>()
  for (const row of rows) {
    const key = normalizeName(row.name)
    if (key == null) continue
    const target = row.deactivatedAt == null ? active : deactivated
    if (!target.has(key)) target.set(key, row.id)
  }
  const out = new Map<string, number>()
  for (const [k, id] of deactivated) out.set(k, id)
  for (const [k, id] of active) out.set(k, id)
  return out
}

export type MetadataReferenceCache = {
  clinicByEhrId: Map<string, number>
  clinicByName: Map<string, number>
  staffByName: Map<string, number>
  appointmentTypeByName: Map<string, number>
  tagsByName: Map<string, { id: number; tagType: string | null; deactivatedAt: Date | null }[]>
  planByName: Map<string, number>
  referralByName: Map<string, number>
  insurerByName: Map<string, { carrierName: string; ehrCarrierId: string | null }>
  locationTimeZoneById: Map<number, string | null>
}

export async function buildMetadataReferenceCache(
  manager: EntityManager,
  orgId: number,
  ehrSystem: number,
): Promise<MetadataReferenceCache> {
  const links = await manager.getRepository(LocationEhrLink).find({
    where: { orgId, ehrSystem },
  })
  const locationIds = [...new Set(links.map((l) => l.locationId))]
  const locations =
    locationIds.length > 0
      ? await manager.getRepository(Location).find({
          where: locationIds.map((id) => ({ id })),
          select: ['id', 'name', 'timeZone'],
        })
      : []
  const locationById = new Map(locations.map((l) => [l.id, l]))

  const clinicByEhrId = new Map<string, number>()
  const ehrIds = [...new Set(links.map((l) => l.ehrId))]
  for (const ehrId of ehrIds) {
    const primary = await findCdrPrimaryLocationLink(manager, orgId, ehrSystem, ehrId)
    if (primary != null) clinicByEhrId.set(String(ehrId), primary.locationId)
  }

  const clinicByName = new Map<string, number>()
  const primaryNames: { name: string; locationId: number }[] = []
  const otherNames: { name: string; locationId: number }[] = []
  for (const link of links) {
    const loc = locationById.get(link.locationId)
    const key = normalizeName(loc?.name)
    if (key == null || loc == null) continue
    if (link.isCdrPrimary) primaryNames.push({ name: loc.name, locationId: loc.id })
    else otherNames.push({ name: loc.name, locationId: loc.id })
  }
  for (const row of primaryNames) {
    const key = normalizeName(row.name)
    if (key != null && !clinicByName.has(key)) clinicByName.set(key, row.locationId)
  }
  for (const row of otherNames) {
    const key = normalizeName(row.name)
    if (key != null && !clinicByName.has(key)) clinicByName.set(key, row.locationId)
  }

  const staff = await manager.getRepository(CdrEhrUser).find({
    where: { orgId, ehrSystem },
    select: ['id', 'fullName', 'givenName', 'familyName', 'credentials', 'deactivatedAt'],
  })
  const staffActive = new Map<string, number>()
  const staffDeactivated = new Map<string, number>()
  for (const user of staff) {
    const target = user.deactivatedAt == null ? staffActive : staffDeactivated
    for (const key of staffNameIndexKeys(user)) {
      if (!target.has(key)) target.set(key, user.id)
    }
  }
  const staffByName = new Map<string, number>()
  for (const [k, id] of staffDeactivated) staffByName.set(k, id)
  for (const [k, id] of staffActive) staffByName.set(k, id)

  const types = await manager.getRepository(CdrAppointmentType).find({
    where: { orgId, ehrSystem },
    select: ['id', 'name', 'deactivatedAt'],
  })
  const appointmentTypeByName = indexByNamePreferActive(types)

  const tags = await manager.getRepository(CdrTag).find({
    where: { orgId, ehrSystem },
    select: ['id', 'name', 'tagType', 'deactivatedAt'],
  })
  const tagsByName = new Map<
    string,
    { id: number; tagType: string | null; deactivatedAt: Date | null }[]
  >()
  for (const tag of tags) {
    const key = normalizeName(tag.name)
    if (key == null) continue
    const list = tagsByName.get(key) ?? []
    list.push({ id: tag.id, tagType: tag.tagType, deactivatedAt: tag.deactivatedAt })
    tagsByName.set(key, list)
  }

  const plans = await manager.getRepository(CdrManagedCarePlan).find({
    where: { orgId, ehrSystem },
    select: ['id', 'name', 'deactivatedAt'],
  })
  const planByName = indexByNamePreferActive(plans)

  const referrals = await manager.getRepository(CdrReferralSource).find({
    where: { orgId, ehrSystem },
    select: ['id', 'name', 'deactivatedAt'],
  })
  const referralByName = indexByNamePreferActive(referrals)

  const insurerRows: { carrierName: string | null; ehrCarrierId: string | null }[] = await manager
    .getRepository(CdrPatientPolicy)
    .createQueryBuilder('p')
    .select('DISTINCT p.carrier_name', 'carrierName')
    .addSelect('p.ehr_carrier_id', 'ehrCarrierId')
    .where('p.org_id = :orgId', { orgId })
    .andWhere('p.ehr_system = :ehrSystem', { ehrSystem })
    .andWhere('p.carrier_name IS NOT NULL')
    .getRawMany()

  const insurerByName = new Map<string, { carrierName: string; ehrCarrierId: string | null }>()
  for (const row of insurerRows) {
    const key = normalizeName(row.carrierName)
    if (key == null || row.carrierName == null) continue
    if (!insurerByName.has(key)) {
      insurerByName.set(key, {
        carrierName: row.carrierName,
        ehrCarrierId: row.ehrCarrierId ?? null,
      })
    }
  }

  return {
    clinicByEhrId,
    clinicByName,
    staffByName,
    appointmentTypeByName,
    tagsByName,
    planByName,
    referralByName,
    insurerByName,
    locationTimeZoneById: new Map(locations.map((loc) => [loc.id, loc.timeZone ?? null])),
  }
}

export function resolveClinicId(
  cache: MetadataReferenceCache,
  clinicId: string | number | null | undefined,
  clinicName?: string | null,
): number | null {
  if (clinicId != null && String(clinicId).trim().length > 0) {
    return cache.clinicByEhrId.get(String(clinicId).trim()) ?? null
  }
  const nameKey = normalizeName(clinicName)
  if (nameKey == null) return null
  return cache.clinicByName.get(nameKey) ?? null
}

export function resolveStaffName(
  cache: MetadataReferenceCache,
  name: string | null | undefined,
): number | null {
  const key = normalizeName(name)
  if (key == null) return null
  return cache.staffByName.get(key) ?? null
}

export function resolveAppointmentTypeName(
  cache: MetadataReferenceCache,
  name: string | null | undefined,
): number | null {
  const key = normalizeName(name)
  if (key == null) return null
  return cache.appointmentTypeByName.get(key) ?? null
}

export function resolveTagName(
  cache: MetadataReferenceCache,
  name: string | null | undefined,
  tagType?: string | null,
): number | null {
  const key = normalizeName(name)
  if (key == null) return null
  const matches = cache.tagsByName.get(key)
  if (matches == null || matches.length === 0) return null
  const typed =
    tagType != null && tagType.trim().length > 0
      ? matches.filter((m) => (m.tagType ?? '').toLowerCase() === tagType.trim().toLowerCase())
      : matches.filter((m) => (m.tagType ?? '').toLowerCase() === 'patient')
  const pool = typed.length > 0 ? typed : matches
  const active = pool.filter((m) => m.deactivatedAt == null)
  return (active[0] ?? pool[0])?.id ?? null
}

export function resolveManagedCarePlanName(
  cache: MetadataReferenceCache,
  name: string | null | undefined,
): number | null {
  const key = normalizeName(name)
  if (key == null) return null
  return cache.planByName.get(key) ?? null
}

export function resolveReferralSourceName(
  cache: MetadataReferenceCache,
  name: string | null | undefined,
): number | null {
  const key = normalizeName(name)
  if (key == null) return null
  return cache.referralByName.get(key) ?? null
}

export function resolveInsurerName(
  cache: MetadataReferenceCache,
  name: string | null | undefined,
): { carrierName: string; ehrCarrierId: string | null } | null {
  const key = normalizeName(name)
  if (key == null) return null
  return cache.insurerByName.get(key) ?? null
}
