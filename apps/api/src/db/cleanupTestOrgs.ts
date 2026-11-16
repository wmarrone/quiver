/**
 * Removes orgs (and everything hanging off them) that were created by the
 * database-backed integration test suites when they were accidentally pointed
 * at a non-test database (e.g. `quiver_dev`).
 *
 * The org names below are the fixed labels used by the `*.integration.test.ts`
 * suites under `apps/api/src/__tests__/**`. Some names are generic (`Test`,
 * `X`, `Other`, ...), so this script is DRY-RUN by default: it prints every
 * candidate with enough context (associated user emails, row counts, created
 * time) to eyeball before anything is deleted.
 *
 *   pnpm --filter @quiver/api cleanup:test-orgs            # dry run (default)
 *   pnpm --filter @quiver/api cleanup:test-orgs --confirm  # actually delete
 *
 * Dependent rows are discovered dynamically from information_schema, so the
 * script does not need to hard-code the full FK graph. Deletion runs with
 * foreign key checks disabled inside a single transaction.
 */
import 'dotenv/config'
import 'reflect-metadata'
import type { QueryRunner } from 'typeorm'
import { AppDataSource } from './data-source'

/**
 * LIKE patterns (MySQL `%` wildcards) matching org names created by the
 * integration suites. Kept explicit rather than a blanket wildcard so a
 * dry-run reviewer can reason about each entry.
 */
const TEST_ORG_NAME_PATTERNS: readonly string[] = [
  // orgProfile.api.integration.test.ts
  'OP %',
  // locations.api.integration.test.ts
  'Loc Enh Org',
  'Loc Valid Org',
  // contactsVendors.api.integration.test.ts
  'CV Own Org',
  'CV No Feature',
  'PG Network',
  'PG Member Practice',
  'Plain A',
  'Plain B',
  // entity.integration.test.ts
  'Test',
  'Test2',
  'RA',
  'RB',
  'ForDomain',
  'ForCognito',
  'Inactive',
  'Gone',
  'CDR Platform',
  'Contact Vendor Org',
  'Hours cascade org',
  'X',
  // guestWorkflow.api.integration.test.ts
  'Guest Test Org %',
  // orgNetwork.api.integration.test.ts
  'Platform %',
  'Net A %',
  'Net B %',
  'Root %',
  'Mid %',
  'Leaf %',
  // users.api.integration.test.ts
  'Practice %',
  'Other',
  // orgRelationships.api.integration.test.ts
  'Platform IT',
  'Audio Place',
  'Dup',
  'Fake platform',
  'Patchy',
  'To Deac',
  'N1 %',
  'N2 %',
  'Pr %',
  'ToAud %',
  'Inv %',
  'Inv2 %',
  'Net %',
  'Net2 %',
  'Y %',
  // tests/integration/marketing/qvr155-guest-runs.test.ts
  'QVR-155 %',
]

interface OrgRow {
  id: number
  name: string
  slug: string
  type: number
  created_at: Date | null
}

function assertNotProduction(dbName: string): void {
  if (/prod/i.test(dbName)) {
    throw new Error(
      `[cleanup] Refusing to run against a database whose name looks like production: "${dbName}".`,
    )
  }
}

async function findCandidateOrgs(qr: QueryRunner): Promise<OrgRow[]> {
  const where = TEST_ORG_NAME_PATTERNS.map(() => 'name LIKE ?').join(' OR ')
  return (await qr.query(
    `SELECT id, name, slug, type, created_at FROM org WHERE ${where} ORDER BY name, id`,
    [...TEST_ORG_NAME_PATTERNS],
  )) as OrgRow[]
}

async function scalarList(qr: QueryRunner, sql: string, params: unknown[]): Promise<number[]> {
  const rows = (await qr.query(sql, params)) as Array<Record<string, number>>
  return rows.map((r) => Object.values(r)[0])
}

/** Column names on `table` (current schema). */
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

async function reportCandidate(qr: QueryRunner, org: OrgRow): Promise<void> {
  const [{ n: userCountRaw }] = (await qr.query('SELECT COUNT(*) AS n FROM user WHERE org_id = ?', [
    org.id,
  ])) as Array<{ n: number | string }>
  const userCount = Number(userCountRaw)
  const emailRows = (await qr.query('SELECT email FROM user WHERE org_id = ? ORDER BY id LIMIT 5', [
    org.id,
  ])) as Array<{ email: string | null }>
  const emails = emailRows.map((r) => r.email ?? '(null)').join(', ')
  const [{ n: locCountRaw }] = (await qr.query(
    'SELECT COUNT(*) AS n FROM location WHERE org_id = ?',
    [org.id],
  )) as Array<{ n: number | string }>
  const locCount = Number(locCountRaw)
  const created = org.created_at != null ? new Date(org.created_at).toISOString() : '(unknown)'
  const allExample =
    emailRows.length > 0 && emailRows.every((r) => (r.email ?? '').endsWith('@example.com'))
  const signal = userCount === 0 ? 'no-users' : allExample ? 'example.com-users' : 'REAL-EMAILS?'
  console.log(
    `  #${String(org.id).padEnd(5)} ${org.name.padEnd(24)} slug=${org.slug} type=${org.type} ` +
      `users=${userCount} locs=${locCount} created=${created} [${signal}]` +
      (userCount > 0 ? `\n        emails: ${emails}` : ''),
  )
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

async function main(): Promise<void> {
  const confirm = process.argv.includes('--confirm')
  await AppDataSource.initialize()
  const dbName = String(AppDataSource.options.database ?? '')
  assertNotProduction(dbName)

  const qr = AppDataSource.createQueryRunner()
  try {
    console.log(
      `[cleanup] target: ${process.env.DB_HOST ?? '127.0.0.1'}:${process.env.DB_PORT ?? '3306'} db="${dbName}"`,
    )
    console.log(
      `[cleanup] mode: ${confirm ? 'DELETE (--confirm)' : 'DRY RUN (pass --confirm to delete)'}`,
    )

    const orgs = await findCandidateOrgs(qr)
    if (orgs.length === 0) {
      console.log('[cleanup] No matching test orgs found. Nothing to do.')
      return
    }

    console.log(`\n[cleanup] ${orgs.length} candidate org(s):`)
    for (const org of orgs) {
      await reportCandidate(qr, org)
    }

    if (!confirm) {
      console.log(
        '\n[cleanup] Dry run complete. Review the list above (watch for [REAL-EMAILS?]), then re-run with --confirm.',
      )
      return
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
        `\n[cleanup] Deleted ${orgDeleted} org(s) and ${totalDeleted - orgDeleted} dependent row(s) ` +
          `(${totalDeleted} total).`,
      )
    } catch (err) {
      await qr.rollbackTransaction()
      throw err
    }
  } finally {
    await qr.release()
    await AppDataSource.destroy()
  }
}

void main().catch((err: unknown) => {
  console.error('[cleanup] Failed:', err)
  process.exit(1)
})
