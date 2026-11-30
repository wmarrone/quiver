import { In, type DataSource, type EntityManager } from 'typeorm'
import { formatContactName } from '@quiver/types'
import { Contact } from '../../entities/Contact'
import { Vendor } from '../../entities/Vendor'

export type VendorLabel = { slug: string; name: string; deactivated: boolean }

export type ContactLabel = {
  slug: string
  displayName: string
  title: string | null
  deactivated: boolean
}

function uniqueIds(ids: readonly (number | null)[]): number[] {
  return [...new Set(ids.filter((id): id is number => id != null))]
}

/**
 * Vendor labels by id for records that already point at them.
 * Looks up by the stored foreign key with no org filter: the caller already passed
 * the record's read scope, and the vendor directory scope must not decide whether
 * a rolled-up record can name its vendor. Selects display fields only.
 */
export async function loadVendorLabels(
  dataSource: DataSource | EntityManager,
  ids: readonly (number | null)[],
): Promise<Map<number, VendorLabel>> {
  const unique = uniqueIds(ids)
  if (unique.length === 0) return new Map()
  const rows = await dataSource.getRepository(Vendor).find({
    where: { id: In(unique) },
    select: ['id', 'slug', 'name', 'deactivatedAt'],
  })
  return new Map(
    rows.map((r) => [r.id, { slug: r.slug, name: r.name, deactivated: r.deactivatedAt != null }]),
  )
}

/** Contact labels by id. Same rules as `loadVendorLabels`; never selects email, phone, or notes. */
export async function loadContactLabels(
  dataSource: DataSource | EntityManager,
  ids: readonly (number | null)[],
): Promise<Map<number, ContactLabel>> {
  const unique = uniqueIds(ids)
  if (unique.length === 0) return new Map()
  const rows = await dataSource.getRepository(Contact).find({
    where: { id: In(unique) },
    select: ['id', 'slug', 'prefix', 'firstName', 'lastName', 'suffix', 'title', 'deactivatedAt'],
  })
  return new Map(
    rows.map((r) => [
      r.id,
      {
        slug: r.slug,
        displayName: formatContactName(r),
        title: r.title,
        deactivated: r.deactivatedAt != null,
      },
    ]),
  )
}
