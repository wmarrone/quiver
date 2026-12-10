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
  DOCUMENT_HOST_TYPE_BY_KEY,
  DOCUMENT_STATUS_BY_KEY,
  INSURANCE_TYPE_BY_CODE,
  OPS_SCOPE_BY_CODE,
  readCatalogCode,
} from '@quiver/types'
import { Document } from '../../entities/Document'
import { storedBoolean } from './storedBoolean'
import { Location } from '../../entities/Location'
import { Org } from '../../entities/Org'
import { VendorContract } from '../../entities/VendorContract'
import { VendorContractRentStep } from '../../entities/VendorContractRentStep'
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
import {
  loadContactLabels,
  loadVendorLabels,
  type ContactLabel,
  type VendorLabel,
} from './masterDataLabels'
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

export function billingFrequencyKey(code: number | null): BillingFrequencyKey | null {
  if (code == null) return null
  return (BILLING_FREQUENCY_BY_CODE.get(code)?.key as BillingFrequencyKey | undefined) ?? null
}

function contractStatusKey(code: number | null): ContractStatusKey | null {
  if (code == null) return null
  return (CONTRACT_STATUS_BY_CODE.get(code)?.key as ContractStatusKey | undefined) ?? null
}

export type VendorContractDocumentRollup = {
  documentCount: number
  hasPendingDocument: boolean
}

const EMPTY_DOCUMENT_ROLLUP: VendorContractDocumentRollup = {
  documentCount: 0,
  hasPendingDocument: false,
}

export function vendorContractDocumentRollup(
  map: Map<number, VendorContractDocumentRollup>,
  contractId: number,
): VendorContractDocumentRollup {
  return map.get(contractId) ?? EMPTY_DOCUMENT_ROLLUP
}

/**
 * Stored-document counts for the given contract ids.
 * Pending uploads set `hasPendingDocument` and are not part of `documentCount`.
 * Removed documents, other host types, and files whose org does not match the contract are excluded.
 */
export async function loadVendorContractDocumentRollups(
  dataSource: DataSource | EntityManager,
  contractIds: number[],
): Promise<Map<number, VendorContractDocumentRollup>> {
  const map = new Map<number, VendorContractDocumentRollup>()
  if (contractIds.length === 0) return map
  const hostType = DOCUMENT_HOST_TYPE_BY_KEY.get('vendor_contract')!.code
  const stored = DOCUMENT_STATUS_BY_KEY.get('stored')!.code
  const pending = DOCUMENT_STATUS_BY_KEY.get('pending')!.code
  const rows = await dataSource
    .getRepository(Document)
    .createQueryBuilder('d')
    .innerJoin(VendorContract, 'vc', 'vc.id = d.hostId AND vc.orgId = d.orgId')
    .select('d.hostId', 'hostId')
    .addSelect('SUM(CASE WHEN d.status = :stored THEN 1 ELSE 0 END)', 'storedCount')
    .addSelect('SUM(CASE WHEN d.status = :pending THEN 1 ELSE 0 END)', 'pendingCount')
    .where('d.deactivatedAt IS NULL')
    .andWhere('d.hostType = :hostType', { hostType })
    .andWhere('d.hostId IN (:...hostIds)', { hostIds: contractIds })
    .setParameter('stored', stored)
    .setParameter('pending', pending)
    .groupBy('d.hostId')
    .getRawMany<{
      hostId: number | string
      storedCount: string | number | null
      pendingCount: string | number | null
    }>()
  for (const row of rows) {
    const storedCount = Number(row.storedCount)
    const pendingCount = Number(row.pendingCount)
    map.set(Number(row.hostId), {
      documentCount: Number.isFinite(storedCount) ? storedCount : 0,
      hasPendingDocument: Number.isFinite(pendingCount) && pendingCount > 0,
    })
  }
  return map
}

export function vendorContractToResponse(
  row: VendorContract,
  vendor: VendorLabel | undefined,
  contact: ContactLabel | undefined,
  locationSlug: string | null,
  appliesToLocationSlugs: string[],
  ownerOrgSlug: string,
  ownerName: string,
  appliesToPracticeSlugs: string[],
  documents: VendorContractDocumentRollup,
  steps: VendorContractResponse['steps'],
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
    vendorSlug: vendor?.slug ?? '',
    vendorName: vendor?.name ?? null,
    vendorDeactivated: vendor?.deactivated ?? false,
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
    contactSlug: contact?.slug ?? null,
    contactName: contact?.displayName ?? null,
    contactTitle: contact?.title ?? null,
    contactDeactivated: contact?.deactivated ?? false,
    portalUrl: row.portalUrl,
    status: contractStatusKey(row.status),
    notes: row.notes,
    appliesToLocationSlugs,
    appliesToPracticeSlugs,
    documentCount: documents.documentCount,
    hasPendingDocument: documents.hasPendingDocument,
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    steps,
  }
}

type RentStepRow = {
  vendorContractId: number | string
  orgId: number | string
  slug: string
  effectiveDate: string
  amountCents: string
  note: string | null
}

type LoadedRentStep = { orgId: number; step: VendorContractResponse['steps'][number] }

/**
 * A raw DATE is a local Date from mysql2, or an ISO string after entity hydration.
 * The calendar day is the local year, month, and day. Slicing String(date) yields
 * the weekday, which is not a date.
 */
function isoDateColumn(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const month = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')
    return `${value.getFullYear()}-${month}-${day}`
  }
  return String(value).slice(0, 10)
}

/** One query for the visible contract ids. Callers drop a step whose org does not match. */
export async function loadRentStepsByContractIds(
  dataSource: DataSource | EntityManager,
  contractIds: number[],
): Promise<Map<number, LoadedRentStep[]>> {
  const map = new Map<number, LoadedRentStep[]>()
  if (contractIds.length === 0) return map
  const rows = await dataSource
    .getRepository(VendorContractRentStep)
    .createQueryBuilder('step')
    .select('step.vendorContractId', 'vendorContractId')
    .addSelect('step.orgId', 'orgId')
    .addSelect('step.slug', 'slug')
    .addSelect('step.effectiveDate', 'effectiveDate')
    .addSelect('step.amountCents', 'amountCents')
    .addSelect('step.note', 'note')
    .where('step.vendorContractId IN (:...ids)', { ids: contractIds })
    .andWhere('step.deactivatedAt IS NULL')
    .getRawMany<RentStepRow>()
  for (const row of rows) {
    const contractId = Number(row.vendorContractId)
    const list = map.get(contractId) ?? []
    list.push({
      orgId: Number(row.orgId),
      step: {
        slug: row.slug,
        effectiveDate: isoDateColumn(row.effectiveDate),
        amountCents: String(row.amountCents),
        note: row.note,
      },
    })
    map.set(contractId, list)
  }
  for (const list of map.values()) {
    list.sort(
      (a, b) =>
        a.step.effectiveDate.localeCompare(b.step.effectiveDate) ||
        a.step.slug.localeCompare(b.step.slug),
    )
  }
  return map
}

export function rentStepsFor(
  loaded: Map<number, LoadedRentStep[]>,
  contractId: number,
  orgId: number,
): VendorContractResponse['steps'] {
  return (loaded.get(contractId) ?? []).filter((row) => row.orgId === orgId).map((row) => row.step)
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
  const vendorMap = await loadVendorLabels(
    dataSource,
    visible.map((r) => r.vendorId),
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
  const documentRollups = await loadVendorContractDocumentRollups(dataSource, visibleIds)
  const rentSteps = await loadRentStepsByContractIds(dataSource, visibleIds)
  return readOk(
    visible.map((row) => {
      const owner = ownerLabels.get(row.orgId)
      return vendorContractToResponse(
        row,
        vendorMap.get(row.vendorId),
        row.contactId != null ? contactMap.get(row.contactId) : undefined,
        row.locationId != null ? (locationMap.get(row.locationId) ?? null) : null,
        appliesMap.get(row.id) ?? [],
        owner?.slug ?? '',
        owner?.name ?? '',
        practiceAppliesMap.get(row.id) ?? [],
        vendorContractDocumentRollup(documentRollups, row.id),
        rentStepsFor(rentSteps, row.id, row.orgId),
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
  const vendorMap = await loadVendorLabels(dataSource, [row.vendorId])
  const contactMap = await loadContactLabels(dataSource, [row.contactId])
  const locationMap = await loadSlugMap(
    dataSource,
    Location,
    row.locationId != null ? [row.locationId] : [],
  )
  const documentRollups = await loadVendorContractDocumentRollups(dataSource, [row.id])
  const rentSteps = await loadRentStepsByContractIds(dataSource, [row.id])
  return readOk(
    vendorContractToResponse(
      row,
      vendorMap.get(row.vendorId),
      row.contactId != null ? contactMap.get(row.contactId) : undefined,
      row.locationId != null ? (locationMap.get(row.locationId) ?? null) : null,
      appliesMap.get(row.id) ?? [],
      owner?.slug ?? '',
      owner?.name ?? '',
      practiceAppliesMap.get(row.id) ?? [],
      vendorContractDocumentRollup(documentRollups, row.id),
      rentStepsFor(rentSteps, row.id, row.orgId),
    ),
  )
}
