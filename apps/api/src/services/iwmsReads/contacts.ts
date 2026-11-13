import type { DataSource } from 'typeorm'
import { In } from 'typeorm'
import type { ContactResponse } from '@quiver/types'
import { formatContactName } from '@quiver/types'
import { Contact } from '../../entities/Contact'
import { PROBLEM_TYPES, problemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { slugParamResult } from '../../util/resourceSlug'
import { nonclinicalAccessProblem } from '../authz/resolveNonclinicalScope'
import { resolveMasterDataScopeOrgIds } from '../masterData/resolveMasterDataScope'
import { readOk, type IwmsReadResult } from './readResult'

export type ListContactsQuery = { includeDeactivated: boolean }
export type GetContactQuery = { slug: string | string[] | undefined; includeDeactivated: boolean }

export function contactToResponse(c: Contact): ContactResponse {
  return {
    id: c.id,
    slug: c.slug,
    orgId: c.orgId,
    prefix: c.prefix,
    firstName: c.firstName,
    lastName: c.lastName,
    suffix: c.suffix,
    displayName: formatContactName(c),
    email: c.email,
    phone: c.phone,
    phoneExt: c.phoneExt,
    title: c.title,
    notes: c.notes,
    deactivatedAt: c.deactivatedAt != null ? c.deactivatedAt.toISOString() : null,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  }
}

const notFound = () => problemResult(404, PROBLEM_TYPES.notFound, 'Contact not found')

export async function listContacts(
  dataSource: DataSource,
  principal: Principal,
  query: ListContactsQuery,
): Promise<IwmsReadResult<ContactResponse[]>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, principal.effectiveOrgId)
  const qb = dataSource
    .getRepository(Contact)
    .createQueryBuilder('c')
    .where('c.orgId IN (:...scopeOrgIds)', { scopeOrgIds })
    .orderBy('c.lastName', 'ASC')
    .addOrderBy('c.firstName', 'ASC')
  if (!query.includeDeactivated) {
    qb.andWhere('c.deactivatedAt IS NULL')
  }
  const rows = await qb.getMany()
  return readOk(rows.map(contactToResponse))
}

export async function getContact(
  dataSource: DataSource,
  principal: Principal,
  query: GetContactQuery,
): Promise<IwmsReadResult<ContactResponse>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const slug = slugParamResult(query.slug, 'Contact', 'format-or-missing')
  if (slug.kind === 'problem') return slug
  const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, principal.effectiveOrgId)
  const c = await dataSource.getRepository(Contact).findOne({
    where: { slug: slug.slug, orgId: In(scopeOrgIds) },
  })
  if (c == null) return notFound()
  if (!query.includeDeactivated && c.deactivatedAt != null) return notFound()
  return readOk(contactToResponse(c))
}
