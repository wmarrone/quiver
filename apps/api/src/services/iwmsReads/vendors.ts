import type { DataSource } from 'typeorm'
import { In } from 'typeorm'
import type { VendorResponse } from '@quiver/types'
import { Contact } from '../../entities/Contact'
import { Vendor } from '../../entities/Vendor'
import { PROBLEM_TYPES, problemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { slugParamResult } from '../../util/resourceSlug'
import { nonclinicalAccessProblem } from '../authz/resolveNonclinicalScope'
import { resolveMasterDataScopeOrgIds } from '../masterData/resolveMasterDataScope'
import { readOk, type IwmsReadResult } from './readResult'

export type ListVendorsQuery = { includeDeactivated: boolean }
export type GetVendorQuery = { slug: string | string[] | undefined; includeDeactivated: boolean }

export function vendorToResponse(v: Vendor, defaultContactSlug: string | null): VendorResponse {
  return {
    id: v.id,
    slug: v.slug,
    orgId: v.orgId,
    name: v.name,
    website: v.website,
    phone: v.phone,
    phoneExt: v.phoneExt,
    addressLine1: v.addressLine1,
    addressLine2: v.addressLine2,
    city: v.city,
    state: v.state,
    postalCode: v.postalCode,
    country: v.country ?? 'US',
    notes: v.notes,
    defaultContactSlug,
    deactivatedAt: v.deactivatedAt != null ? v.deactivatedAt.toISOString() : null,
    createdAt: v.createdAt.toISOString(),
    updatedAt: v.updatedAt.toISOString(),
  }
}

export async function loadDefaultContactSlugs(
  dataSource: DataSource,
  vendors: readonly Vendor[],
): Promise<Map<number, string>> {
  const ids = [
    ...new Set(vendors.map((v) => v.defaultContactId).filter((id): id is number => id != null)),
  ]
  if (ids.length === 0) {
    return new Map()
  }
  const contacts = await dataSource.getRepository(Contact).find({
    where: { id: In(ids) },
    select: ['id', 'slug'],
  })
  return new Map(contacts.map((c) => [c.id, c.slug]))
}

export async function slugForDefaultContact(
  dataSource: DataSource,
  defaultContactId: number | null,
  knownSlug?: string | null,
): Promise<string | null> {
  if (knownSlug !== undefined) {
    return knownSlug
  }
  if (defaultContactId == null) {
    return null
  }
  const map = await loadDefaultContactSlugs(dataSource, [{ defaultContactId } as Vendor])
  return map.get(defaultContactId) ?? null
}

const notFound = () => problemResult(404, PROBLEM_TYPES.notFound, 'Vendor not found')

export async function listVendors(
  dataSource: DataSource,
  principal: Principal,
  query: ListVendorsQuery,
): Promise<IwmsReadResult<VendorResponse[]>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, principal.effectiveOrgId)
  const qb = dataSource
    .getRepository(Vendor)
    .createQueryBuilder('v')
    .where('v.orgId IN (:...scopeOrgIds)', { scopeOrgIds })
    .orderBy('v.name', 'ASC')
  if (!query.includeDeactivated) {
    qb.andWhere('v.deactivatedAt IS NULL')
  }
  const rows = await qb.getMany()
  const slugByContactId = await loadDefaultContactSlugs(dataSource, rows)
  return readOk(
    rows.map((v) =>
      vendorToResponse(
        v,
        v.defaultContactId != null ? (slugByContactId.get(v.defaultContactId) ?? null) : null,
      ),
    ),
  )
}

export async function getVendor(
  dataSource: DataSource,
  principal: Principal,
  query: GetVendorQuery,
): Promise<IwmsReadResult<VendorResponse>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const slug = slugParamResult(query.slug, 'Vendor', 'format-or-missing')
  if (slug.kind === 'problem') return slug
  const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, principal.effectiveOrgId)
  const v = await dataSource.getRepository(Vendor).findOne({
    where: { slug: slug.slug, orgId: In(scopeOrgIds) },
  })
  if (v == null) return notFound()
  if (!query.includeDeactivated && v.deactivatedAt != null) return notFound()
  return readOk(vendorToResponse(v, await slugForDefaultContact(dataSource, v.defaultContactId)))
}
