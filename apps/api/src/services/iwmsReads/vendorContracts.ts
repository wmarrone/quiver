import type { DataSource, EntityManager } from 'typeorm'
import { In } from 'typeorm'
import type {
  BillingFrequencyKey,
  ContractStatusKey,
  ContractTypeKey,
  OpsScopeKey,
  VendorContractResponse,
} from '@quiver/types'
import {
  BILLING_FREQUENCY_BY_CODE,
  CONTRACT_STATUS_BY_CODE,
  CONTRACT_TYPE_BY_CODE,
  INSURANCE_TYPE_BY_CODE,
  OPS_SCOPE_BY_CODE,
  readCatalogCode,
} from '@quiver/types'
import { Contact } from '../../entities/Contact'
import { storedBoolean } from './storedBoolean'
import { Location } from '../../entities/Location'
import { Org } from '../../entities/Org'
import { Vendor } from '../../entities/Vendor'
import { VendorContract } from '../../entities/VendorContract'
import { VendorContractLocation } from '../../entities/VendorContractLocation'
import { VendorContractPractice } from '../../entities/VendorContractPractice'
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
import { readOk, type IwmsReadResult } from './readResult'

export type ListVendorContractsQuery = { includeDeactivated: boolean }
export type GetVendorContractQuery = {
  slug: string | string[] | undefined
  includeDeactivated: boolean
}

export function scopeKey(code: number): OpsScopeKey {
  const def = OPS_SCOPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown ops scope code ${code}`)
  return def.key as OpsScopeKey
}

export function contractTypeKey(code: number): ContractTypeKey | null {
  return readCatalogCode(code, CONTRACT_TYPE_BY_CODE).key
}

function billingFrequencyKey(code: number | null): BillingFrequencyKey | null {
  if (code == null) return null
  return (BILLING_FREQUENCY_BY_CODE.get(code)?.key as BillingFrequencyKey | undefined) ?? null
}

function contractStatusKey(code: number | null): ContractStatusKey | null {
  if (code == null) return null
  return (CONTRACT_STATUS_BY_CODE.get(code)?.key as ContractStatusKey | undefined) ?? null
}

export function vendorContractToResponse(
  row: VendorContract,
  vendorSlug: string,
  contactSlug: string | null,
  locationSlug: string | null,
  appliesToLocationSlugs: string[],
  ownerOrgSlug: string,
  ownerName: string,
  appliesToPracticeSlugs: string[],
): VendorContractResponse {
  const contractType = readCatalogCode(row.contractType, CONTRACT_TYPE_BY_CODE)
  const insuranceType = readCatalogCode(row.insuranceType, INSURANCE_TYPE_BY_CODE)
  return {
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    ownerOrgSlug,
    ownerName,
    scope: scopeKey(row.scope),
    locationSlug,
    vendorSlug,
    contractType: contractType.key,
    contractTypeUnknown: contractType.unknownLabel,
    insuranceType: insuranceType.key,
    insuranceTypeUnknown: insuranceType.unknownLabel,
    description: row.description,
    amountCents: row.amountCents,
    billingFrequency: billingFrequencyKey(row.billingFrequency),
    startDate: row.startDate,
    endDate: row.endDate,
    renewalDate: row.renewalDate,
    autoRenew: storedBoolean(row.autoRenew) ?? false,
    cancellationNoticeDays: row.cancellationNoticeDays,
    accountNumber: row.accountNumber,
    contactSlug,
    portalUrl: row.portalUrl,
    status: contractStatusKey(row.status),
    notes: row.notes,
    appliesToLocationSlugs,
    appliesToPracticeSlugs,
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function loadAppliesToSlugsByContractIds(
  dataSource: DataSource | EntityManager,
  contractIds: number[],
): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>()
  if (contractIds.length === 0) return map
  const rows = await dataSource
    .getRepository(VendorContractLocation)
    .createQueryBuilder('vcl')
    .innerJoin(Location, 'loc', 'loc.id = vcl.locationId')
    .select('vcl.vendorContractId', 'vendorContractId')
    .addSelect('loc.slug', 'slug')
    .where('vcl.vendorContractId IN (:...ids)', { ids: contractIds })
    .orderBy('loc.slug', 'ASC')
    .getRawMany<{ vendorContractId: number; slug: string }>()
  for (const row of rows) {
    const list = map.get(row.vendorContractId) ?? []
    list.push(row.slug)
    map.set(row.vendorContractId, list)
  }
  return map
}

export async function loadAppliesToPracticeSlugsByContractIds(
  dataSource: DataSource | EntityManager,
  contractIds: number[],
): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>()
  if (contractIds.length === 0) return map
  const rows = await dataSource
    .getRepository(VendorContractPractice)
    .createQueryBuilder('vcp')
    .innerJoin(Org, 'org', 'org.id = vcp.practiceOrgId')
    .select('vcp.vendorContractId', 'vendorContractId')
    .addSelect('org.slug', 'slug')
    .where('vcp.vendorContractId IN (:...ids)', { ids: contractIds })
    .orderBy('org.slug', 'ASC')
    .getRawMany<{ vendorContractId: number; slug: string }>()
  for (const row of rows) {
    const list = map.get(row.vendorContractId) ?? []
    list.push(row.slug)
    map.set(row.vendorContractId, list)
  }
  return map
}

export async function loadSlugMap(
  dataSource: DataSource | EntityManager,
  entity: typeof Vendor | typeof Contact | typeof Location,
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

const notFound = () => problemResult(404, PROBLEM_TYPES.notFound, 'Vendor contract not found')

export async function listVendorContracts(
  dataSource: DataSource,
  principal: Principal,
  query: ListVendorContractsQuery,
): Promise<IwmsReadResult<VendorContractResponse[]>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: ['operational.facilities.manage'],
  })
  if (scopeOrgIds.length === 0) return readOk([])
  const qb = dataSource
    .getRepository(VendorContract)
    .createQueryBuilder('vc')
    .where('vc.orgId IN (:...orgIds)', { orgIds: scopeOrgIds })
    .orderBy('vc.updatedAt', 'DESC')
  if (!query.includeDeactivated) {
    qb.andWhere('vc.deactivatedAt IS NULL')
  }
  const rows = await qb.getMany()
  const ids = rows.map((r) => r.id)
  const appliesIdMap = await loadAppliesToLocationIds(dataSource, 'contract', ids)
  const visible = rows.filter((row) =>
    rowVisibleByLocationAndCoverage(
      principal.nonclinicalScope,
      row.locationId,
      appliesIdMap.get(row.id) ?? [],
    ),
  )
  const visibleIds = visible.map((r) => r.id)
  const appliesMap = await loadAppliesToSlugsByContractIds(dataSource, visibleIds)
  const practiceAppliesMap = await loadAppliesToPracticeSlugsByContractIds(dataSource, visibleIds)
  const ownerLabels = await loadOrgOwnerLabels(
    dataSource,
    visible.map((r) => r.orgId),
  )
  const vendorMap = await loadSlugMap(
    dataSource,
    Vendor,
    visible.map((r) => r.vendorId),
  )
  const contactMap = await loadSlugMap(
    dataSource,
    Contact,
    visible.map((r) => r.contactId).filter((id): id is number => id != null),
  )
  const locationMap = await loadSlugMap(
    dataSource,
    Location,
    visible.map((r) => r.locationId).filter((id): id is number => id != null),
  )
  return readOk(
    visible.map((row) => {
      const owner = ownerLabels.get(row.orgId)
      return vendorContractToResponse(
        row,
        vendorMap.get(row.vendorId) ?? '',
        row.contactId != null ? (contactMap.get(row.contactId) ?? null) : null,
        row.locationId != null ? (locationMap.get(row.locationId) ?? null) : null,
        appliesMap.get(row.id) ?? [],
        owner?.slug ?? '',
        owner?.name ?? '',
        practiceAppliesMap.get(row.id) ?? [],
      )
    }),
  )
}

export async function getVendorContract(
  dataSource: DataSource,
  principal: Principal,
  query: GetVendorContractQuery,
): Promise<IwmsReadResult<VendorContractResponse>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const slug = slugParamResult(query.slug, 'Vendor contract', 'format-or-missing')
  if (slug.kind === 'problem') return slug
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: ['operational.facilities.manage'],
  })
  if (scopeOrgIds.length === 0) return notFound()
  const row = await dataSource.getRepository(VendorContract).findOne({
    where: { slug: slug.slug, orgId: In(scopeOrgIds) },
  })
  if (row == null) return notFound()
  if (!query.includeDeactivated && row.deactivatedAt != null) return notFound()
  const appliesIds = await loadAppliesToLocationIds(dataSource, 'contract', [row.id])
  if (
    !rowVisibleByLocationAndCoverage(
      principal.nonclinicalScope,
      row.locationId,
      appliesIds.get(row.id) ?? [],
    )
  ) {
    return outOfUnitScopeNotFoundProblem('Vendor contract not found')
  }
  const appliesMap = await loadAppliesToSlugsByContractIds(dataSource, [row.id])
  const practiceAppliesMap = await loadAppliesToPracticeSlugsByContractIds(dataSource, [row.id])
  const ownerLabels = await loadOrgOwnerLabels(dataSource, [row.orgId])
  const owner = ownerLabels.get(row.orgId)
  const vendorMap = await loadSlugMap(dataSource, Vendor, [row.vendorId])
  const contactMap = await loadSlugMap(
    dataSource,
    Contact,
    row.contactId != null ? [row.contactId] : [],
  )
  const locationMap = await loadSlugMap(
    dataSource,
    Location,
    row.locationId != null ? [row.locationId] : [],
  )
  return readOk(
    vendorContractToResponse(
      row,
      vendorMap.get(row.vendorId) ?? '',
      row.contactId != null ? (contactMap.get(row.contactId) ?? null) : null,
      row.locationId != null ? (locationMap.get(row.locationId) ?? null) : null,
      appliesMap.get(row.id) ?? [],
      owner?.slug ?? '',
      owner?.name ?? '',
      practiceAppliesMap.get(row.id) ?? [],
    ),
  )
}
