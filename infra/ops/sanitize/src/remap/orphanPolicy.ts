import { requireClassB } from '../badValues/classB.js'
import type { MapEntry } from '../map/mapSchema.js'
import type { PackSource } from '../pack/packDump.js'
import {
  columnOn,
  foreignKeyFor,
  liveTables,
  quoteIdent,
  queryRows,
  type LiveSchema,
  type SqlConn,
  type SqlRow,
} from '../schema-coverage/liveSchema.js'

export type OrphanAction = 'fail' | 'clear' | 'delete_row'

export interface OrphanTally {
  table: string
  column: string
  cleared: number
  deleted: number
}

export interface OrphanColumn {
  entry: MapEntry
  domain: string
  sentinel: boolean
}

interface Planned {
  column: OrphanColumn
  action: OrphanAction
  count: number
}

export function orphanAction(
  entry: MapEntry,
  source: PackSource,
  hasForeignKey: boolean,
): OrphanAction {
  const sources = entry.sources
  const localOnly = sources?.length === 1 && sources[0] === 'local'
  if (hasForeignKey && !(localOnly && source === 'local')) return 'fail'
  if (entry.orphan_policy === undefined) return 'fail'
  if (sources !== undefined && !sources.includes(source)) return 'fail'
  return entry.orphan_policy
}

export function orphanLimit(entry: MapEntry, rows: number): number {
  if (entry.orphan_limit !== undefined) return entry.orphan_limit
  return Math.max(1000, rows * 0.005)
}

export function orphanAbort(table: string, column: string, count: number): never {
  requireClassB('orphan_ceiling')
  throw new Error(`orphan foreign key ${table}.${column} count=${count}`)
}

export function emptyMapAbort(table: string, column: string): never {
  throw new Error(`empty id map ${table}.${column}`)
}

function countOf(rows: SqlRow[], field: string): number {
  const value = rows[0]?.[field]
  if (typeof value === 'number') return value
  if (value == null) return 0
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function sentinelSql(columnSql: string, sentinel: boolean): string {
  return sentinel ? ` AND c.${columnSql} NOT IN (-1, 0)` : ''
}

function orphanFrom(column: OrphanColumn): string {
  const tableSql = quoteIdent(column.entry.table)
  const columnSql = quoteIdent(column.entry.column ?? '')
  const extra = sentinelSql(columnSql, column.sentinel)
  const where = `c.${columnSql} IS NOT NULL${extra} AND m.old_id IS NULL`
  return `FROM ${tableSql} AS c LEFT JOIN \`_sanitize_idmap\` AS m ON m.table_name = ? AND m.old_id = c.${columnSql} WHERE ${where}`
}

function presentSql(column: OrphanColumn): string {
  const tableSql = quoteIdent(column.entry.table)
  const columnSql = quoteIdent(column.entry.column ?? '')
  const extra = column.sentinel ? ` AND ${columnSql} NOT IN (-1, 0)` : ''
  return `SELECT COUNT(*) AS present_count FROM ${tableSql} WHERE ${columnSql} IS NOT NULL${extra}`
}

async function countQuery(
  conn: SqlConn,
  sql: string,
  params: unknown[],
  field: string,
): Promise<number> {
  return countOf(await queryRows(conn, sql, params), field)
}

export function rejectClear(column: OrphanColumn, schema: LiveSchema, action: OrphanAction): void {
  if (action !== 'clear') return
  const live = columnOn(schema, column.entry.table, column.entry.column ?? '')
  if (live !== undefined && !live.nullable) {
    throw new Error(`clear on required column ${column.entry.table}.${column.entry.column ?? ''}`)
  }
}

async function planColumn(
  conn: SqlConn,
  schema: LiveSchema,
  column: OrphanColumn,
  source: PackSource,
  permuted: ReadonlySet<string>,
): Promise<Planned> {
  const table = column.entry.table
  const name = column.entry.column ?? ''
  const idmap = await countQuery(
    conn,
    'SELECT COUNT(*) AS idmap_count FROM `_sanitize_idmap` WHERE `table_name` = ?',
    [column.domain],
    'idmap_count',
  )
  const present = await countQuery(conn, presentSql(column), [], 'present_count')
  const live = new Set(liveTables(schema))
  if (idmap === 0 && present > 0 && live.has(column.domain) && !permuted.has(column.domain)) {
    emptyMapAbort(table, name)
  }
  const count = await countQuery(
    conn,
    `SELECT COUNT(*) AS orphan_count ${orphanFrom(column)}`,
    [column.domain],
    'orphan_count',
  )
  const rows = await countQuery(
    conn,
    `SELECT COUNT(*) AS row_count FROM ${quoteIdent(table)}`,
    [],
    'row_count',
  )
  const hasForeignKey = foreignKeyFor(schema, table, name) !== undefined
  const action = orphanAction(column.entry, source, hasForeignKey)
  if (count > 0) rejectClear(column, schema, action)
  if (count > orphanLimit(column.entry, rows)) orphanAbort(table, name, count)
  if (action === 'fail' && count > 0) orphanAbort(table, name, count)
  return { column, action, count }
}

function clearSql(column: OrphanColumn): string {
  const tableSql = quoteIdent(column.entry.table)
  const columnSql = quoteIdent(column.entry.column ?? '')
  const extra = sentinelSql(columnSql, column.sentinel)
  return `UPDATE ${tableSql} AS c LEFT JOIN \`_sanitize_idmap\` AS m ON m.table_name = ? AND m.old_id = c.${columnSql} SET c.${columnSql} = NULL WHERE c.${columnSql} IS NOT NULL${extra} AND m.old_id IS NULL`
}

async function mutate(conn: SqlConn, planned: Planned): Promise<OrphanTally> {
  const table = planned.column.entry.table
  const column = planned.column.entry.column ?? ''
  const tally = { table, column, cleared: 0, deleted: 0 }
  if (planned.count === 0 || planned.action === 'fail') return tally
  const sql =
    planned.action === 'clear' ? clearSql(planned.column) : `DELETE c ${orphanFrom(planned.column)}`
  await conn.query(sql, [planned.column.domain])
  if (planned.action === 'clear') tally.cleared = planned.count
  else tally.deleted = planned.count
  return tally
}

export async function enforceOrphans(
  conn: SqlConn,
  schema: LiveSchema,
  columns: readonly OrphanColumn[],
  source: PackSource,
  permuted: ReadonlySet<string>,
): Promise<OrphanTally[]> {
  const planned: Planned[] = []
  for (const column of columns)
    planned.push(await planColumn(conn, schema, column, source, permuted))
  const tallies: OrphanTally[] = []
  for (const item of planned) tallies.push(await mutate(conn, item))
  return tallies.filter((tally) => tally.cleared > 0 || tally.deleted > 0)
}
