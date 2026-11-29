import type { DataSource, EntityManager } from 'typeorm'
import { In, IsNull } from 'typeorm'
import type { LocationHoursEntry, LocationResponse } from '@quiver/types'
import {
  CLINIC_TYPE_BY_CODE,
  isLocationType,
  LOCATION_TENURE_BY_CODE,
  OPERATING_SCHEDULE_BY_CODE,
  OPERATIONAL_STATUS_BY_CODE,
  PHONE_TYPE_BY_CODE,
  type ClinicTypeKey,
  type LocationTenureKey,
  type OperatingScheduleKey,
  type OperationalStatusKey,
  type PhoneTypeKey,
  type UsTimeZoneId,
} from '@quiver/types'
import { Location } from '../../entities/Location'
import { storedBoolean } from './storedBoolean'
import { LocationHours } from '../../entities/LocationHours'
import { LocationTag } from '../../entities/LocationTag'
import { LocationTagAssignment } from '../../entities/LocationTagAssignment'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { PROBLEM_TYPES, problemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { slugParamResult } from '../../util/resourceSlug'
import {
  inScopeLocationIds,
  locationInNonclinicalScope,
  nonclinicalAccessProblem,
  outOfUnitScopeNotFoundProblem,
} from '../authz/resolveNonclinicalScope'
import { loadOrgOwnerLabels } from '../operational/opsScopeWriteTarget'
import { resolveReadableOpsScopeOrgIds } from '../operational/readableOpsScope'
import { readOk, type IwmsReadResult } from './readResult'

export type ListLocationsQuery = { includeDeactivated: boolean; type: unknown }
export type GetLocationQuery = { slug: string | string[] | undefined; includeDeactivated: boolean }

/** MySQL TIME may come back as `HH:MM:SS` or `HH:MM:SS.ffffff`; API exposes `HH:MM`. */
function formatTimeToHhMm(value: string | null): string | null {
  if (value == null || value === '') return null
  const m = /^(\d{2}):(\d{2})/.exec(value)
  return m != null ? `${m[1]}:${m[2]}` : null
}

export function hoursToEntries(rows: LocationHours[]): LocationHoursEntry[] {
  return rows
    .slice()
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.id - b.id)
    .map((h) => ({
      dayOfWeek: h.dayOfWeek,
      opensAt: formatTimeToHhMm(h.opensAt),
      closesAt: formatTimeToHhMm(h.closesAt),
      isClosed: Boolean(h.isClosed),
    }))
}

export function locationToResponse(
  l: Location,
  hours: LocationHoursEntry[],
  ownerOrgSlug: string,
  ownerName: string,
  ownerEhrSystem: number | null,
  ownerEhrPracticeId: string | null,
  operatingUnitSlug: string | null,
  tagSlugs: string[],
): LocationResponse {
  return {
    id: l.id,
    slug: l.slug,
    orgId: l.orgId,
    ownerOrgSlug,
    ownerName,
    ownerEhrSystem,
    ownerEhrPracticeId,
    name: l.name,
    type: l.type as LocationResponse['type'],
    addressLine1: l.addressLine1,
    addressLine2: l.addressLine2,
    city: l.city,
    state: l.state,
    postalCode: l.postalCode,
    country: l.country ?? 'US',
    phone: l.phone,
    phoneExt: l.phoneExt,
    phoneType:
      l.phoneType != null
        ? ((PHONE_TYPE_BY_CODE.get(l.phoneType)?.key as PhoneTypeKey | undefined) ?? null)
        : null,
    email: l.email,
    clinicType:
      l.clinicType != null
        ? ((CLINIC_TYPE_BY_CODE.get(l.clinicType)?.key as ClinicTypeKey | undefined) ?? null)
        : null,
    fax: l.fax,
    website: l.website,
    taxId: l.taxId,
    squareFootage: l.squareFootage,
    treatmentRoomCount: l.treatmentRoomCount,
    internalCode: l.internalCode,
    timeZone: (l.timeZone as UsTimeZoneId | null) ?? null,
    tenure:
      l.tenure != null
        ? ((LOCATION_TENURE_BY_CODE.get(l.tenure)?.key as LocationTenureKey | undefined) ?? null)
        : null,
    hasMortgage: storedBoolean(l.hasMortgage),
    occupiedSince: l.occupiedSince,
    operatingSchedule:
      l.operatingSchedule != null
        ? ((OPERATING_SCHEDULE_BY_CODE.get(l.operatingSchedule)?.key as
            | OperatingScheduleKey
            | undefined) ?? null)
        : null,
    operationalStatus:
      l.operationalStatus != null
        ? ((OPERATIONAL_STATUS_BY_CODE.get(l.operationalStatus)?.key as
            | OperationalStatusKey
            | undefined) ?? null)
        : null,
    acquiredDate: l.acquiredDate,
    hours,
    openedOn: l.openedOn,
    operatingUnitSlug,
    tagSlugs,
    deactivatedAt: l.deactivatedAt != null ? l.deactivatedAt.toISOString() : null,
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  }
}

export async function loadOperatingUnitSlugByIds(
  dataSource: DataSource | EntityManager,
  operatingUnitIds: number[],
): Promise<Map<number, string>> {
  const map = new Map<number, string>()
  const ids = [...new Set(operatingUnitIds.filter((id) => id != null))]
  if (ids.length === 0) return map
  const rows = await dataSource.getRepository(OperatingUnit).find({
    where: { id: In(ids), deactivatedAt: IsNull() },
    select: ['id', 'slug'],
  })
  for (const row of rows) {
    map.set(row.id, row.slug)
  }
  return map
}

export async function loadTagSlugsByLocationIds(
  dataSource: DataSource | EntityManager,
  locationIds: number[],
): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>()
  if (locationIds.length === 0) return map
  const rows = await dataSource
    .getRepository(LocationTagAssignment)
    .createQueryBuilder('a')
    .innerJoin(LocationTag, 't', 't.id = a.locationTagId')
    .select('a.locationId', 'locationId')
    .addSelect('t.slug', 'slug')
    .where('a.locationId IN (:...ids)', { ids: locationIds })
    .andWhere('t.deactivatedAt IS NULL')
    .orderBy('t.name', 'ASC')
    .getRawMany<{ locationId: number; slug: string }>()
  for (const row of rows) {
    const list = map.get(row.locationId)
    if (list != null) {
      list.push(row.slug)
    } else {
      map.set(row.locationId, [row.slug])
    }
  }
  return map
}

export async function loadHoursByLocationIds(
  dataSource: DataSource | EntityManager,
  locationIds: number[],
): Promise<Map<number, LocationHours[]>> {
  const map = new Map<number, LocationHours[]>()
  if (locationIds.length === 0) return map
  const rows = await dataSource.getRepository(LocationHours).find({
    where: { locationId: In(locationIds) },
    order: { dayOfWeek: 'ASC', id: 'ASC' },
  })
  for (const row of rows) {
    const list = map.get(row.locationId)
    if (list != null) {
      list.push(row)
    } else {
      map.set(row.locationId, [row])
    }
  }
  return map
}

const notFound = () => problemResult(404, PROBLEM_TYPES.notFound, 'Location not found')

export async function listLocations(
  dataSource: DataSource,
  principal: Principal,
  query: ListLocationsQuery,
): Promise<IwmsReadResult<LocationResponse[]>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: ['org-admin.locations.manage', 'operational.facilities.manage'],
  })
  if (scopeOrgIds.length === 0) return readOk([])
  const qb = dataSource
    .getRepository(Location)
    .createQueryBuilder('l')
    .where('l.orgId IN (:...orgIds)', { orgIds: scopeOrgIds })
    .orderBy('l.name', 'ASC')
  const scopedIds = inScopeLocationIds(principal.nonclinicalScope)
  if (scopedIds != null) {
    if (scopedIds.length === 0) return readOk([])
    qb.andWhere('l.id IN (:...scopedIds)', { scopedIds })
  }
  if (!query.includeDeactivated) {
    qb.andWhere('l.deactivatedAt IS NULL')
  }
  if (query.type != null && query.type !== '') {
    if (typeof query.type !== 'string' || !isLocationType(query.type)) {
      return problemResult(
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid query',
        'type must be physical or virtual',
      )
    }
    qb.andWhere('l.type = :t', { t: query.type })
  }
  const rows = await qb.getMany()
  const locationIds = rows.map((r) => r.id)
  const hoursMap = await loadHoursByLocationIds(dataSource, locationIds)
  const ouSlugMap = await loadOperatingUnitSlugByIds(
    dataSource,
    rows.map((r) => r.operatingUnitId).filter((id): id is number => id != null),
  )
  const tagSlugMap = await loadTagSlugsByLocationIds(dataSource, locationIds)
  const ownerLabels = await loadOrgOwnerLabels(
    dataSource,
    rows.map((r) => r.orgId),
  )
  return readOk(
    rows.map((l) => {
      const owner = ownerLabels.get(l.orgId)
      return locationToResponse(
        l,
        hoursToEntries(hoursMap.get(l.id) ?? []),
        owner?.slug ?? '',
        owner?.name ?? '',
        owner?.ehrSystem ?? null,
        owner?.ehrPracticeId ?? null,
        l.operatingUnitId != null ? (ouSlugMap.get(l.operatingUnitId) ?? null) : null,
        tagSlugMap.get(l.id) ?? [],
      )
    }),
  )
}

export async function getLocation(
  dataSource: DataSource,
  principal: Principal,
  query: GetLocationQuery,
): Promise<IwmsReadResult<LocationResponse>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const slug = slugParamResult(query.slug, 'Location', 'format-or-missing')
  if (slug.kind === 'problem') return slug
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: ['org-admin.locations.manage', 'operational.facilities.manage'],
  })
  if (scopeOrgIds.length === 0) return notFound()
  const l = await dataSource
    .getRepository(Location)
    .findOne({ where: { slug: slug.slug, orgId: In(scopeOrgIds) } })
  if (l == null) return notFound()
  if (!query.includeDeactivated && l.deactivatedAt != null) return notFound()
  if (!locationInNonclinicalScope(principal.nonclinicalScope, l.id)) {
    return outOfUnitScopeNotFoundProblem('Location not found')
  }
  const hoursMap = await loadHoursByLocationIds(dataSource, [l.id])
  const ouSlugMap = await loadOperatingUnitSlugByIds(
    dataSource,
    l.operatingUnitId != null ? [l.operatingUnitId] : [],
  )
  const tagSlugMap = await loadTagSlugsByLocationIds(dataSource, [l.id])
  const ownerLabels = await loadOrgOwnerLabels(dataSource, [l.orgId])
  const owner = ownerLabels.get(l.orgId)
  return readOk(
    locationToResponse(
      l,
      hoursToEntries(hoursMap.get(l.id) ?? []),
      owner?.slug ?? '',
      owner?.name ?? '',
      owner?.ehrSystem ?? null,
      owner?.ehrPracticeId ?? null,
      l.operatingUnitId != null ? (ouSlugMap.get(l.operatingUnitId) ?? null) : null,
      tagSlugMap.get(l.id) ?? [],
    ),
  )
}
