import { logInfo } from '../log.js'
import { SmokeFailure } from './smokeFailure.js'
import { quoteIdent } from '../ident.js'
import { asRow, cellText, type SqlConn } from '../sqlConn.js'
import { deleteRowsTables } from '../pack/mysqldumpArgs.js'
import type { MapFile } from '../map/mapSchema.js'

function num(value: unknown): number {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  return Number(cellText(value))
}

export async function migrationHead(conn: SqlConn): Promise<string> {
  const rows = await conn.query('SELECT MAX(`timestamp`) AS ts FROM typeorm_migrations')
  return cellText(asRow(rows[0]).ts) ?? ''
}

async function tableNames(conn: SqlConn): Promise<Set<string>> {
  const rows = await conn.query(
    'SELECT TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE()',
  )
  return new Set(rows.map((row) => String(asRow(row).name)))
}

function mapTables(map: MapFile): string[] {
  return [...new Set(map.entries.map((entry) => entry.table))]
}

/** Production-run substitute for an app boot. Failure names the table, not a row. */
export async function schemaCheck(
  conn: SqlConn,
  map: MapFile,
  timestampBefore: string,
): Promise<void> {
  const rows = await conn.query(
    'SELECT COUNT(*) AS n, MAX(`timestamp`) AS ts FROM typeorm_migrations',
  )
  const head = asRow(rows[0])
  if (num(head.n) < 1) throw new SmokeFailure('smoke fail typeorm_migrations count=0')
  if ((cellText(head.ts) ?? '') !== timestampBefore)
    throw new SmokeFailure('smoke fail typeorm_migrations.timestamp count=1')
  const names = await tableNames(conn)
  for (const table of mapTables(map)) {
    if (!names.has(table)) throw new SmokeFailure(`smoke fail ${table} count=0`)
  }
  for (const required of ['express_session', 'rate_limit_hit']) {
    if (!names.has(required)) throw new SmokeFailure(`smoke fail ${required} count=0`)
  }
  for (const table of deleteRowsTables(map)) {
    if (!names.has(table)) throw new SmokeFailure(`smoke fail ${table} count=0`)
    const counted = await conn.query(`SELECT COUNT(*) AS n FROM ${quoteIdent(table)}`)
    if (num(asRow(counted[0]).n) !== 0) throw new SmokeFailure(`smoke fail ${table} count=1`)
  }
  logInfo('schema check passed', { tables: names.size })
}
