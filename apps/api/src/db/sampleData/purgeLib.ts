/**
 * Shared FK-agnostic purge of sample orgs (used by purge CLI and run.ts --reset).
 */
import type { QueryRunner } from 'typeorm'

interface OrgRow {
  id: number
  name: string
  slug: string
  type: number
}

async function scalarList(qr: QueryRunner, sql: string, params: unknown[]): Promise<number[]> {
  const rows = (await qr.query(sql, params)) as Array<Record<string, number>>
  return rows.map((r) => Object.values(r)[0]!)
}

async function tableColumns(qr: QueryRunner, table: string): Promise<Set<string>> {
  const rows = (await qr.query(
    `SELECT column_name AS c FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = ?`,
    [table],
  )) as Array<{ c: string }>
  return new Set(rows.map((r) => r.c))
}

async function baseTables(qr: QueryRunner): Promise<string[]> {
  const rows = (await qr.query(
    `SELECT table_name AS t FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'`,
  )) as Array<{ t: string }>
  return rows.map((r) => r.t)
}

async function deleteFromColumn(
  qr: QueryRunner,
  table: string,
  column: string,
  ids: number[],
): Promise<number> {
  if (ids.length === 0) {
    return 0
  }
  const placeholders = ids.map(() => '?').join(', ')
  const result = (await qr.query(
    `DELETE FROM \`${table}\` WHERE \`${column}\` IN (${placeholders})`,
    ids,
  )) as { affectedRows?: number }
  return result.affectedRows ?? 0
}

export async function findSampleOrgs(qr: QueryRunner, orgPrefix: string): Promise<OrgRow[]> {
  return (await qr.query(`SELECT id, name, slug, type FROM org WHERE name LIKE ? ORDER BY id`, [
    `${orgPrefix}%`,
  ])) as OrgRow[]
}

/**
 * FK-agnostic delete of sample orgs and dependents.
 * Sweeps org_id, source_org_id, target_org_id, location_id, user_id, and practice_org_id.
 */
export async function purgeSampleOrgs(
  qr: QueryRunner,
  orgPrefix: string,
  opts: { dryRun: boolean },
): Promise<{ orgCount: number; deletedRows: number }> {
  const orgs = await findSampleOrgs(qr, orgPrefix)
  if (orgs.length === 0) {
    console.log(`[sample-data:purge] No orgs matching prefix "${orgPrefix}".`)
    return { orgCount: 0, deletedRows: 0 }
  }

  console.log(`[sample-data:purge] ${orgs.length} candidate org(s):`)
  for (const org of orgs) {
    console.log(`  #${org.id} ${org.name} slug=${org.slug} type=${org.type}`)
  }

  if (opts.dryRun) {
    console.log('[sample-data:purge] Dry run — no deletes.')
    return { orgCount: orgs.length, deletedRows: 0 }
  }

  const orgIds = orgs.map((o) => o.id)
  const locationIds = await scalarList(
    qr,
    `SELECT id FROM location WHERE org_id IN (${orgIds.map(() => '?').join(', ')})`,
    orgIds,
  )
  const userIds = await scalarList(
    qr,
    `SELECT id FROM user WHERE org_id IN (${orgIds.map(() => '?').join(', ')})`,
    orgIds,
  )

  const tables = await baseTables(qr)
  let totalDeleted = 0

  await qr.startTransaction()
  try {
    await qr.query('SET FOREIGN_KEY_CHECKS = 0')
    for (const table of tables) {
      if (table === 'org' || table === 'typeorm_migrations') {
        continue
      }
      const cols = await tableColumns(qr, table)
      if (cols.has('source_org_id') || cols.has('target_org_id')) {
        if (cols.has('source_org_id')) {
          totalDeleted += await deleteFromColumn(qr, table, 'source_org_id', orgIds)
        }
        if (cols.has('target_org_id')) {
          totalDeleted += await deleteFromColumn(qr, table, 'target_org_id', orgIds)
        }
      }
      if (cols.has('org_id')) {
        totalDeleted += await deleteFromColumn(qr, table, 'org_id', orgIds)
      }
      if (cols.has('practice_org_id')) {
        totalDeleted += await deleteFromColumn(qr, table, 'practice_org_id', orgIds)
      }
      if (cols.has('location_id')) {
        totalDeleted += await deleteFromColumn(qr, table, 'location_id', locationIds)
      }
      if (cols.has('user_id')) {
        totalDeleted += await deleteFromColumn(qr, table, 'user_id', userIds)
      }
    }
    const orgDeleted = await deleteFromColumn(qr, 'org', 'id', orgIds)
    totalDeleted += orgDeleted
    await qr.query('SET FOREIGN_KEY_CHECKS = 1')
    await qr.commitTransaction()
    console.log(
      `[sample-data:purge] Deleted ${orgDeleted} org(s) and ${totalDeleted - orgDeleted} dependent row(s) (${totalDeleted} total).`,
    )
    return { orgCount: orgDeleted, deletedRows: totalDeleted }
  } catch (err) {
    await qr.rollbackTransaction()
    throw err
  }
}
