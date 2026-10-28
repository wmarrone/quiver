import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import {
  columnOn,
  foreignKeyFor,
  isGeneratedExtra,
  isSingleIdPrimaryKey,
  queryRows,
  quoteIdent,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import { assertWatermark } from '../sql/watermark.js'

export interface RemapStatement {
  sql: string
  params: unknown[]
}

function domainFor(schema: LiveSchema, entry: MapEntry): string {
  const column = entry.column ?? ''
  if (entry.remap_format === 'sentinel_location') return 'location'
  if (entry.remap_domain !== undefined) return entry.remap_domain
  const foreign = foreignKeyFor(schema, entry.table, column)
  if (foreign === undefined) {
    throw new Error(`surrogate_int missing remap_domain ${entry.table}.${column}`)
  }
  return foreign.referencedTable
}

function statementsFor(
  table: string,
  column: string,
  domain: string,
  sentinel: boolean,
): RemapStatement[] {
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  const parentSql = quoteIdent(domain)
  const where = sentinel ? ` WHERE c.${columnSql} NOT IN (-1, 0)` : ''
  const dangling = sentinel
    ? `c.${columnSql} IS NOT NULL AND c.${columnSql} NOT IN (-1, 0) AND p.\`id\` IS NULL`
    : `c.${columnSql} IS NOT NULL AND p.\`id\` IS NULL`
  return [
    {
      sql: `UPDATE ${tableSql} AS c JOIN \`_sanitize_idmap\` AS m ON m.table_name = ? AND m.old_id = c.${columnSql} SET c.${columnSql} = m.new_id${where}`,
      params: [domain],
    },
    {
      sql: `SELECT COUNT(*) AS c FROM ${tableSql} AS c LEFT JOIN ${parentSql} AS p ON p.\`id\` = c.${columnSql} WHERE ${dangling}`,
      params: [],
    },
  ]
}

export function remapStatements(
  schema: LiveSchema,
  entries: readonly MapEntry[],
): RemapStatement[] {
  const statements: RemapStatement[] = []
  for (const entry of entries) {
    if (entry.column === undefined || entry.action !== 'structural_remap') continue
    const sentinel = entry.remap_format === 'sentinel_location'
    if (entry.remap_format !== 'surrogate_int' && !sentinel) continue
    const live = columnOn(schema, entry.table, entry.column)
    if (live !== undefined && isGeneratedExtra(live.extra)) continue
    if (entry.column === 'id' && isSingleIdPrimaryKey(schema, entry.table)) continue
    statements.push(...statementsFor(entry.table, entry.column, domainFor(schema, entry), sentinel))
  }
  return statements
}

async function danglingCount(conn: SqlConn, statement: RemapStatement): Promise<number> {
  const rows = await queryRows(conn, statement.sql, statement.params)
  const value = rows[0]?.c
  if (typeof value === 'number') return value
  if (value === undefined || value === null) return 0
  return Number(value)
}

export async function applyRemap(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  runId: string,
): Promise<void> {
  await assertWatermark(conn, runId)
  logInfo('apply remap')
  await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  await conn.query('START TRANSACTION')
  try {
    const dangling = await applyStatements(conn, remapStatements(schema, entries))
    if (dangling !== 0) throw new Error(`dangling foreign key count ${dangling}`)
    await conn.query('COMMIT')
  } catch (error) {
    await conn.query('ROLLBACK')
    throw error
  } finally {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1')
  }
}

async function applyStatements(
  conn: SqlConn,
  statements: readonly RemapStatement[],
): Promise<number> {
  let dangling = 0
  for (const statement of statements) {
    if (statement.sql.startsWith('SELECT COUNT')) {
      dangling += await danglingCount(conn, statement)
      continue
    }
    await conn.query(statement.sql, statement.params)
  }
  return dangling
}
