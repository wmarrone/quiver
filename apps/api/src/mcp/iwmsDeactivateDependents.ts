import type { EntityManager } from 'typeorm'

export type VendorDependents = {
  activeVendorContractCount: number
}

export type ContactDependents = {
  activeOpsLicenseCount: number
  activeOrgProfileCount: number
  activeVendorCount: number
  activeVendorContractCount: number
}

const ID_TABLE: Readonly<Record<string, string>> = {
  location_tag: 'location_tag',
  contact: 'contact',
  vendor: 'vendor',
}

function countOf(rows: unknown): number {
  const row = Array.isArray(rows) ? (rows[0] as { n?: unknown } | undefined) : undefined
  const n = Number(row?.n)
  return Number.isFinite(n) ? n : 0
}

async function count(manager: EntityManager, sql: string, params: unknown[]): Promise<number> {
  return countOf(await manager.query(sql, params))
}

/** Active contracts that name this vendor. Deactivated contracts do not count. */
export async function activeVendorContractCount(
  manager: EntityManager,
  vendorId: number,
): Promise<number> {
  return count(
    manager,
    `SELECT COUNT(*) AS n FROM \`vendor_contract\`
     WHERE \`vendor_id\` = ? AND \`deactivated_at\` IS NULL`,
    [vendorId],
  )
}

export async function vendorDeactivateDependents(
  manager: EntityManager,
  vendorId: number,
): Promise<VendorDependents> {
  return { activeVendorContractCount: await activeVendorContractCount(manager, vendorId) }
}

export async function contactDeactivateDependents(
  manager: EntityManager,
  contactId: number,
): Promise<ContactDependents> {
  const [activeOpsLicenseCount, activeOrgProfileCount, activeVendorCount, contractCount] =
    await Promise.all([
      count(
        manager,
        `SELECT COUNT(*) AS n FROM \`ops_license\`
         WHERE \`contact_id\` = ? AND \`deactivated_at\` IS NULL`,
        [contactId],
      ),
      count(
        manager,
        `SELECT COUNT(*) AS n FROM \`org_operational_profile\`
         WHERE \`deactivated_at\` IS NULL
           AND (\`owner_contact_id\` = ? OR \`primary_contact_id\` = ?)`,
        [contactId, contactId],
      ),
      count(
        manager,
        `SELECT COUNT(*) AS n FROM \`vendor\`
         WHERE \`default_contact_id\` = ? AND \`deactivated_at\` IS NULL`,
        [contactId],
      ),
      count(
        manager,
        `SELECT COUNT(*) AS n FROM \`vendor_contract\`
         WHERE \`contact_id\` = ? AND \`deactivated_at\` IS NULL`,
        [contactId],
      ),
    ])
  return {
    activeOpsLicenseCount,
    activeOrgProfileCount,
    activeVendorCount,
    activeVendorContractCount: contractCount,
  }
}

export function dependentsBlock(counts: Record<string, number>): boolean {
  return Object.values(counts).some((n) => n > 0)
}

/** Location-tag assignments for this tag. There is no deactivated flag on the join. */
export async function assignedLocationCount(
  manager: EntityManager,
  locationTagId: number,
): Promise<number> {
  return count(
    manager,
    `SELECT COUNT(*) AS n FROM \`location_tag_assignment\` WHERE \`location_tag_id\` = ?`,
    [locationTagId],
  )
}

export async function recordIdBySlug(
  manager: EntityManager,
  resource: string,
  slug: string,
): Promise<number | null> {
  const table = ID_TABLE[resource]
  if (table == null) return null
  const rows = (await manager.query(
    `SELECT \`id\` AS id FROM \`${table}\` WHERE \`slug\` = ? LIMIT 1`,
    [slug],
  )) as { id?: unknown }[]
  const id = Number(rows[0]?.id)
  return Number.isInteger(id) && id > 0 ? id : null
}
