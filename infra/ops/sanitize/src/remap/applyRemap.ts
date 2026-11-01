import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import {
  columnOn,
  foreignKeyFor,
  inUniqueIndex,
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
  kind?: 'offset' | 'add' | 'place' | 'clear'
  label?: string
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

function danglingSelect(
  table: string,
  column: string,
  domain: string,
  sentinel: boolean,
): RemapStatement {
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  const parentSql = quoteIdent(domain)
  const dangling = sentinel
    ? `c.${columnSql} IS NOT NULL AND c.${columnSql} NOT IN (-1, 0) AND p.\`id\` IS NULL`
    : `c.${columnSql} IS NOT NULL AND p.\`id\` IS NULL`
  return {
    sql: `SELECT COUNT(*) AS c FROM ${tableSql} AS c LEFT JOIN ${parentSql} AS p ON p.\`id\` = c.${columnSql} WHERE ${dangling}`,
    params: [],
    label: `${table}.${column}`,
  }
}

function clearMissing(
  table: string,
  column: string,
  domain: string,
  sentinel: boolean,
): RemapStatement {
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  const keep = sentinel ? ` AND c.${columnSql} NOT IN (-1, 0)` : ''
  return {
    sql: `UPDATE ${tableSql} AS c LEFT JOIN \`_sanitize_idmap\` AS m ON m.table_name = ? AND m.new_id = c.${columnSql} SET c.${columnSql} = NULL WHERE c.${columnSql} IS NOT NULL${keep} AND m.new_id IS NULL`,
    params: [domain],
    kind: 'clear',
    label: `${table}.${column}`,
  }
}

function directUpdate(
  table: string,
  column: string,
  domain: string,
  sentinel: boolean,
): RemapStatement {
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  const where = sentinel ? ` WHERE c.${columnSql} NOT IN (-1, 0)` : ''
  return {
    sql: `UPDATE ${tableSql} AS c JOIN \`_sanitize_idmap\` AS m ON m.table_name = ? AND m.old_id = c.${columnSql} SET c.${columnSql} = m.new_id${where}`,
    params: [domain],
  }
}

function offsetSql(table: string, column: string): string {
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  return `SELECT GREATEST(COALESCE((SELECT MAX(\`old_id\`) FROM \`_sanitize_idmap\` WHERE \`table_name\` = ?), 0), COALESCE((SELECT MAX(${columnSql}) FROM ${tableSql} WHERE ${columnSql} > 0), 0)) AS offset`
}

function uniqueShift(table: string, column: string, domain: string): RemapStatement[] {
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  return [
    { sql: offsetSql(table, column), params: [domain], kind: 'offset' },
    {
      sql: `UPDATE ${tableSql} SET ${columnSql} = ${columnSql} + ? WHERE ${columnSql} > 0`,
      params: [],
      kind: 'add',
    },
    {
      sql: `UPDATE ${tableSql} AS c JOIN \`_sanitize_idmap\` AS m ON m.table_name = ? AND m.old_id = c.${columnSql} - ? SET c.${columnSql} = m.new_id`,
      params: [domain],
      kind: 'place',
    },
  ]
}

function statementsFor(
  schema: LiveSchema,
  table: string,
  column: string,
  domain: string,
  sentinel: boolean,
): RemapStatement[] {
  const write = inUniqueIndex(schema, table, column)
    ? uniqueShift(table, column, domain)
    : [directUpdate(table, column, domain, sentinel)]
  return [
    ...write,
    clearMissing(table, column, domain, sentinel),
    danglingSelect(table, column, domain, sentinel),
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
    statements.push(
      ...statementsFor(schema, entry.table, entry.column, domainFor(schema, entry), sentinel),
    )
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

function intRemap(entry: MapEntry): boolean {
  return (
    entry.column !== undefined &&
    entry.action === 'structural_remap' &&
    (entry.remap_format === 'surrogate_int' || entry.remap_format === 'sentinel_location')
  )
}

function orphanProbe(table: string, column: string, sentinel: boolean): string {
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  const keep = sentinel ? ` AND c.${columnSql} NOT IN (-1, 0)` : ''
  return `SELECT 1 AS c FROM ${tableSql} AS c LEFT JOIN \`_sanitize_idmap\` AS oldm ON oldm.table_name = ? AND oldm.old_id = c.${columnSql} LEFT JOIN \`_sanitize_idmap\` AS newm ON newm.table_name = ? AND newm.new_id = c.${columnSql} WHERE c.${columnSql} IS NOT NULL${keep} AND oldm.old_id IS NULL AND newm.new_id IS NULL LIMIT 1`
}

async function relaxRequiredOrphans(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
): Promise<void> {
  for (const entry of entries) {
    if (!intRemap(entry)) continue
    const column = entry.column ?? ''
    if (column === 'id' && isSingleIdPrimaryKey(schema, entry.table)) continue
    const live = columnOn(schema, entry.table, column)
    if (live === undefined || live.nullable || isGeneratedExtra(live.extra)) continue
    const domain = domainFor(schema, entry)
    const sentinel = entry.remap_format === 'sentinel_location'
    const rows = await queryRows(conn, orphanProbe(entry.table, column, sentinel), [domain, domain])
    if (rows.length === 0) continue
    const tableSql = quoteIdent(entry.table)
    await conn.query(`ALTER TABLE ${tableSql} MODIFY ${quoteIdent(column)} ${live.columnType} NULL`)
    logInfo(`relaxed foreign key ${entry.table}.${column}`)
  }
}

export async function applyRemap(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  runId: string,
): Promise<void> {
  await assertWatermark(conn, runId)
  logInfo('apply remap')
  await relaxRequiredOrphans(conn, schema, entries)
  await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  await conn.query('START TRANSACTION')
  try {
    await applyStatements(conn, remapStatements(schema, entries))
    await conn.query('COMMIT')
  } catch (error) {
    await conn.query('ROLLBACK')
    throw error
  } finally {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1')
  }
}

async function readOffset(conn: SqlConn, statement: RemapStatement): Promise<number> {
  const rows = await queryRows(conn, statement.sql, statement.params)
  const value = rows[0]?.offset
  const offset = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(offset) ? offset : 0
}

function affectedRows(result: unknown): number {
  if (result === null || typeof result !== 'object' || !('affectedRows' in result)) return 0
  const value = result.affectedRows
  return typeof value === 'number' ? value : Number(value ?? 0)
}

async function applyStatements(
  conn: SqlConn,
  statements: readonly RemapStatement[],
): Promise<void> {
  let offset = 0
  for (const statement of statements) {
    if (statement.kind === 'offset') {
      offset = await readOffset(conn, statement)
      continue
    }
    if (statement.kind === 'add') {
      if (offset !== 0) await conn.query(statement.sql, [offset])
      continue
    }
    if (statement.kind === 'place') {
      if (offset !== 0) await conn.query(statement.sql, [...statement.params, offset])
      continue
    }
    if (statement.kind === 'clear') {
      const [result] = await conn.query(statement.sql, statement.params)
      const cleared = affectedRows(result)
      if (cleared > 0) logInfo(`cleared foreign key ${statement.label ?? ''}`, { count: cleared })
      continue
    }
    if (statement.sql.startsWith('SELECT COUNT')) {
      const count = await danglingCount(conn, statement)
      if (count !== 0) throw new Error(`dangling foreign key ${statement.label ?? ''}`)
      continue
    }
    await conn.query(statement.sql, statement.params)
  }
}
