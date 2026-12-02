import { In, type DataSource, type EntityManager } from 'typeorm'
import type { LicenseStatusKey, OpsLicenseResponse, OpsScopeKey } from '@quiver/types'
import {
  LICENSE_STATUS_BY_CODE,
  LICENSE_TYPE_BY_CODE,
  OPS_SCOPE_BY_CODE,
  readCatalogCode,
} from '@quiver/types'
import { Location } from '../../entities/Location'
import { OpsLicense } from '../../entities/OpsLicense'
import { OpsLicenseLocation } from '../../entities/OpsLicenseLocation'
import { OpsLicensePractice } from '../../entities/OpsLicensePractice'
import { Org } from '../../entities/Org'
import { PROBLEM_TYPES, problemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { slugParamResult } from '../../util/resourceSlug'
import { loadAppliesToLocationIds } from '../authz/nonclinicalHostScope'
import {
  nonclinicalAccessProblem,
  outOfUnitScopeNotFoundProblem,
  rowVisibleByLocationAndCoverage,
} from '../authz/resolveNonclinicalScope'
import { loadOrgOwnerLabels } from '../operational/opsScopeWriteTarget'
import { resolveReadableOpsScopeOrgIds } from '../operational/readableOpsScope'
import { loadContactLabels, type ContactLabel } from './masterDataLabels'
import { readOk, type IwmsReadResult } from './readResult'

export type ListOpsLicensesQuery = { includeDeactivated: boolean }
export type GetOpsLicenseQuery = {
  slug: string | string[] | undefined
  includeDeactivated: boolean
}

export function scopeKey(code: number): OpsScopeKey {
  const def = OPS_SCOPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown ops scope code ${code}`)
  return def.key as OpsScopeKey
}

function licenseStatusKey(code: number | null): LicenseStatusKey | null {
  if (code == null) return null
  return (LICENSE_STATUS_BY_CODE.get(code)?.key as LicenseStatusKey | undefined) ?? null
}

export function opsLicenseToResponse(
  row: OpsLicense,
  contact: ContactLabel | undefined,
  locationSlug: string | null,
  appliesToLocationSlugs: string[],
  ownerOrgSlug: string,
  ownerName: string,
  appliesToPracticeSlugs: string[],
): OpsLicenseResponse {
  const licenseType = readCatalogCode(row.licenseType, LICENSE_TYPE_BY_CODE)
  return {
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    ownerOrgSlug,
    ownerName,
    scope: scopeKey(row.scope),
    locationSlug,
    licenseType: licenseType.key,
    licenseTypeUnknown: licenseType.unknownLabel,
    issuingAuthority: row.issuingAuthority,
    licenseNumber: row.licenseNumber,
    issuedDate: row.issuedDate,
    expirationDate: row.expirationDate,
    renewalDate: row.renewalDate,
    status: licenseStatusKey(row.status),
    contactSlug: contact?.slug ?? null,
    contactName: contact?.displayName ?? null,
    contactTitle: contact?.title ?? null,
    contactDeactivated: contact?.deactivated ?? false,
    portalUrl: row.portalUrl,
    notes: row.notes,
    appliesToLocationSlugs,
    appliesToPracticeSlugs,
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function loadAppliesToSlugsByLicenseIds(
  dataSource: DataSource | EntityManager,
  licenseIds: number[],
): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>()
  if (licenseIds.length === 0) return map
  const rows = await dataSource
    .getRepository(OpsLicenseLocation)
    .createQueryBuilder('oll')
    .innerJoin(Location, 'loc', 'loc.id = oll.locationId')
    .select('oll.opsLicenseId', 'opsLicenseId')
    .addSelect('loc.slug', 'slug')
    .where('oll.opsLicenseId IN (:...ids)', { ids: licenseIds })
    .orderBy('loc.slug', 'ASC')
    .getRawMany<{ opsLicenseId: number; slug: string }>()
  for (const row of rows) {
    const list = map.get(row.opsLicenseId) ?? []
    list.push(row.slug)
    map.set(row.opsLicenseId, list)
  }
  return map
}

export async function loadAppliesToPracticeSlugsByLicenseIds(
  dataSource: DataSource | EntityManager,
  licenseIds: number[],
): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>()
  if (licenseIds.length === 0) return map
  const rows = await dataSource
    .getRepository(OpsLicensePractice)
    .createQueryBuilder('olp')
    .innerJoin(Org, 'org', 'org.id = olp.practiceOrgId')
    .select('olp.opsLicenseId', 'opsLicenseId')
    .addSelect('org.slug', 'slug')
    .where('olp.opsLicenseId IN (:...ids)', { ids: licenseIds })
    .orderBy('org.slug', 'ASC')
    .getRawMany<{ opsLicenseId: number; slug: string }>()
  for (const row of rows) {
    const list = map.get(row.opsLicenseId) ?? []
    list.push(row.slug)
    map.set(row.opsLicenseId, list)
  }
  return map
}

export async function loadSlugMap(
  dataSource: DataSource | EntityManager,
  entity: typeof Location,
  ids: number[],
): Promise<Map<number, string>> {
  const map = new Map<number, string>()
  if (ids.length === 0) return map
  const rows = await dataSource.getRepository(entity).find({
    where: { id: In(ids) },
    select: ['id', 'slug'],
  })
  for (const r of rows) {
    map.set(r.id, r.slug)
  }
  return map
}

const notFound = () => problemResult(404, PROBLEM_TYPES.notFound, 'Ops license not found')

export async function listOpsLicenses(
  dataSource: DataSource,
  principal: Principal,
  query: ListOpsLicensesQuery,
): Promise<IwmsReadResult<OpsLicenseResponse[]>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: ['operational.facilities.manage'],
  })
  if (scopeOrgIds.length === 0) return readOk([])
  const qb = dataSource
    .getRepository(OpsLicense)
    .createQueryBuilder('ol')
    .where('ol.orgId IN (:...orgIds)', { orgIds: scopeOrgIds })
    .orderBy('ol.updatedAt', 'DESC')
  if (!query.includeDeactivated) {
    qb.andWhere('ol.deactivatedAt IS NULL')
  }
  const rows = await qb.getMany()
  const ids = rows.map((r) => r.id)
  const appliesIdMap = await loadAppliesToLocationIds(dataSource, 'license', ids)
  const visible = rows.filter((row) =>
    rowVisibleByLocationAndCoverage(
      principal.nonclinicalScope,
      row.locationId,
      appliesIdMap.get(row.id) ?? [],
    ),
  )
  const visibleIds = visible.map((r) => r.id)
  const appliesMap = await loadAppliesToSlugsByLicenseIds(dataSource, visibleIds)
  const practiceAppliesMap = await loadAppliesToPracticeSlugsByLicenseIds(dataSource, visibleIds)
  const ownerLabels = await loadOrgOwnerLabels(
    dataSource,
    visible.map((r) => r.orgId),
  )
  const contactMap = await loadContactLabels(
    dataSource,
    visible.map((r) => r.contactId),
  )
  const locationMap = await loadSlugMap(
    dataSource,
    Location,
    visible.map((r) => r.locationId).filter((id): id is number => id != null),
  )
  return readOk(
    visible.map((row) => {
      const owner = ownerLabels.get(row.orgId)
      return opsLicenseToResponse(
        row,
        row.contactId != null ? contactMap.get(row.contactId) : undefined,
        row.locationId != null ? (locationMap.get(row.locationId) ?? null) : null,
        appliesMap.get(row.id) ?? [],
        owner?.slug ?? '',
        owner?.name ?? '',
        practiceAppliesMap.get(row.id) ?? [],
      )
    }),
  )
}

export async function getOpsLicense(
  dataSource: DataSource,
  principal: Principal,
  query: GetOpsLicenseQuery,
): Promise<IwmsReadResult<OpsLicenseResponse>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const slug = slugParamResult(query.slug, 'Ops license', 'format-or-missing')
  if (slug.kind === 'problem') return slug
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: ['operational.facilities.manage'],
  })
  if (scopeOrgIds.length === 0) return notFound()
  const row = await dataSource.getRepository(OpsLicense).findOne({
    where: { slug: slug.slug, orgId: In(scopeOrgIds) },
  })
  if (row == null) return notFound()
  if (!query.includeDeactivated && row.deactivatedAt != null) return notFound()
  const appliesIds = await loadAppliesToLocationIds(dataSource, 'license', [row.id])
  if (
    !rowVisibleByLocationAndCoverage(
      principal.nonclinicalScope,
      row.locationId,
      appliesIds.get(row.id) ?? [],
    )
  ) {
    return outOfUnitScopeNotFoundProblem('Ops license not found')
  }
  const appliesMap = await loadAppliesToSlugsByLicenseIds(dataSource, [row.id])
  const practiceAppliesMap = await loadAppliesToPracticeSlugsByLicenseIds(dataSource, [row.id])
  const ownerLabels = await loadOrgOwnerLabels(dataSource, [row.orgId])
  const owner = ownerLabels.get(row.orgId)
  const contactMap = await loadContactLabels(dataSource, [row.contactId])
  const locationMap = await loadSlugMap(
    dataSource,
    Location,
    row.locationId != null ? [row.locationId] : [],
  )
  return readOk(
    opsLicenseToResponse(
      row,
      row.contactId != null ? contactMap.get(row.contactId) : undefined,
      row.locationId != null ? (locationMap.get(row.locationId) ?? null) : null,
      appliesMap.get(row.id) ?? [],
      owner?.slug ?? '',
      owner?.name ?? '',
      practiceAppliesMap.get(row.id) ?? [],
    ),
  )
}
