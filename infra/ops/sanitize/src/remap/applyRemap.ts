import type { MapEntry } from '../map/mapSchema.js'
import type { PackSource } from '../pack/packDump.js'
import { logInfo } from '../log.js'
import { logPhase } from '../measure/visibility.js'
import { permutationTables } from './assignSurrogates.js'
import { enforceOrphans, type OrphanColumn, type OrphanTally } from './orphanPolicy.js'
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
  kind?: 'offset' | 'add' | 'place'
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
    label: `${table}.${column}`,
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
  const label = `${table}.${column}`
  return [
    { sql: offsetSql(table, column), params: [domain], kind: 'offset', label },
    {
      sql: `UPDATE ${tableSql} SET ${columnSql} = ${columnSql} + ? WHERE ${columnSql} > 0`,
      params: [],
      kind: 'add',
      label,
    },
    {
      sql: `UPDATE ${tableSql} AS c JOIN \`_sanitize_idmap\` AS m ON m.table_name = ? AND m.old_id = c.${columnSql} - ? SET c.${columnSql} = m.new_id`,
      params: [domain],
      kind: 'place',
      label,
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
  return [...write, danglingSelect(table, column, domain, sentinel)]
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

function orphanColumns(schema: LiveSchema, entries: readonly MapEntry[]): OrphanColumn[] {
  const columns: OrphanColumn[] = []
  for (const entry of entries) {
    if (entry.column === undefined || entry.action !== 'structural_remap') continue
    const sentinel = entry.remap_format === 'sentinel_location'
    if (entry.remap_format !== 'surrogate_int' && !sentinel) continue
    const live = columnOn(schema, entry.table, entry.column)
    if (live !== undefined && isGeneratedExtra(live.extra)) continue
    if (entry.column === 'id' && isSingleIdPrimaryKey(schema, entry.table)) continue
    columns.push({ entry, domain: domainFor(schema, entry), sentinel })
  }
  return columns
}

function logTallies(tallies: readonly OrphanTally[]): void {
  for (const tally of tallies) {
    logInfo(`orphan foreign key ${tally.table}.${tally.column}`, {
      cleared: tally.cleared,
      deleted: tally.deleted,
    })
  }
}

export async function applyRemap(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  runId: string,
  source: PackSource = 'prod-clone',
): Promise<OrphanTally[]> {
  await assertWatermark(conn, runId)
  logInfo('apply remap')
  await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  await conn.query('START TRANSACTION')
  try {
    const tallies = await enforceOrphans(
      conn,
      schema,
      orphanColumns(schema, entries),
      source,
      new Set(permutationTables(schema, entries)),
    )
    await applyStatements(conn, remapStatements(schema, entries))
    await conn.query('COMMIT')
    logTallies(tallies)
    return tallies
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

function writtenRows(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result
  if (header === null || typeof header !== 'object' || Array.isArray(header)) return 0
  const value = (header as { affectedRows?: unknown }).affectedRows
  const count = typeof value === 'bigint' ? Number(value) : Number(value ?? 0)
  return Number.isFinite(count) ? count : 0
}

async function applyStatements(
  conn: SqlConn,
  statements: readonly RemapStatement[],
): Promise<void> {
  let offset = 0
  let logged = ''
  let rows = 0
  let started = Date.now()
  for (const statement of statements) {
    const table = statement.label?.split('.')[0]
    if (table !== undefined && table !== logged) {
      if (logged !== '') {
        await conn.query('COMMIT')
        logPhase({ phase: 'remap', table: logged, rows, ms: Date.now() - started })
        await conn.query('START TRANSACTION')
      }
      logged = table
      rows = 0
      started = Date.now()
    }
    const began = Date.now()
    if (statement.kind === 'offset') offset = await readOffset(conn, statement)
    else if (statement.kind === 'add') {
      if (offset !== 0) rows += writtenRows(await conn.query(statement.sql, [offset]))
    } else if (statement.kind === 'place') {
      if (offset !== 0)
        rows += writtenRows(await conn.query(statement.sql, [...statement.params, offset]))
    } else if (statement.sql.startsWith('SELECT COUNT')) {
      const count = await danglingCount(conn, statement)
      if (count !== 0) throw new Error(`dangling foreign key ${statement.label ?? ''}`)
    } else rows += writtenRows(await conn.query(statement.sql, statement.params))
    logPhase({
      phase: 'statement',
      table,
      column: statement.label?.split('.')[1],
      ms: Date.now() - began,
    })
  }
  if (logged !== '') {
    await conn.query('COMMIT')
    logPhase({ phase: 'remap', table: logged, rows, ms: Date.now() - started })
  }
}
