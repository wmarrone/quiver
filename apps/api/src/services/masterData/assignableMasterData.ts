import { IsNull, In, type DataSource } from 'typeorm'
import { formatContactName, type AssignableMasterDataResponse } from '@quiver/types'
import { Contact } from '../../entities/Contact'
import { Vendor } from '../../entities/Vendor'
import { resolveMasterDataScopeOrgIds } from './resolveMasterDataScope'

/**
 * Active vendors and contacts a record owned by `owner` may be assigned: the owner's
 * master-data scope, the same scope `resolveOwnerMasterAssignment` accepts on write.
 * Callers must already have passed the write-on-owner check for the form this serves.
 * Selects slug and display fields only.
 */
export async function listAssignableMasterData(
  dataSource: DataSource,
  input: {
    owner: { id: number; slug: string; name: string }
    effectiveOrgId: number
    include: 'vendors-and-contacts' | 'contacts'
  },
): Promise<AssignableMasterDataResponse> {
  const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, input.owner.id)
  const where = { orgId: In(scopeOrgIds), deactivatedAt: IsNull() }
  const vendors =
    input.include === 'vendors-and-contacts'
      ? await dataSource.getRepository(Vendor).find({
          where,
          select: ['id', 'slug', 'name'],
          order: { name: 'ASC' },
        })
      : []
  const contacts = await dataSource.getRepository(Contact).find({
    where,
    select: ['id', 'slug', 'prefix', 'firstName', 'lastName', 'suffix', 'title'],
    order: { lastName: 'ASC', firstName: 'ASC' },
  })
  return {
    ownerOrgSlug: input.owner.slug,
    ownerName: input.owner.name,
    vendors: vendors.map((v) => ({ slug: v.slug, name: v.name })),
    contacts: contacts.map((c) => ({
      slug: c.slug,
      displayName: formatContactName(c),
      title: c.title,
    })),
    canCreateInline: scopeOrgIds.includes(input.effectiveOrgId),
  }
}
