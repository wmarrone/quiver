import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import { idText, queryRows, quoteIdent, type SqlConn } from './liveSchema.js'
import { expectedContainer, jsonColumnText, parseJsonCell, pathIsCovered } from './jsonPathWalk.js'

const KEY_SEGMENT = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

export function collapsedPath(path: string): string {
  return path
    .split('.')
    .map((part) => {
      if (!part.endsWith('[]')) return KEY_SEGMENT.test(part) ? part : '<key>'
      const name = part.slice(0, -2)
      if (name === '') return '[]'
      return `${KEY_SEGMENT.test(name) ? name : '<key>'}[]`
    })
    .join('.')
}

const PAGE = 5000

const OPEN_GUARDS = new Set([
  'open_map_scalars_or_short_codes',
  'vcp_monthly_override_map',
  'option_weights_number_map',
  'subscales_number_map',
  'errors_summary_counts',
  'plain_path_segments',
])

function isContainer(value: unknown): value is Record<string, unknown> | unknown[] {
  return value !== null && typeof value === 'object'
}

function mappedPaths(entries: readonly MapEntry[], table: string): Set<string> {
  const paths = new Set<string>()
  for (const entry of entries) {
    if (entry.table === table && entry.path !== undefined) paths.add(entry.path)
  }
  return paths
}

function stoppedPaths(entries: readonly MapEntry[], table: string): Set<string> {
  const stopped = new Set<string>()
  for (const entry of entries) {
    if (entry.table !== table || entry.path === undefined) continue
    const open = entry.guard !== undefined && OPEN_GUARDS.has(entry.guard)
    if (entry.action === 'secrets_null' || open) stopped.add(entry.path)
  }
  return stopped
}

function tally(counts: Map<string, number>, path: string): void {
  counts.set(path, (counts.get(path) ?? 0) + 1)
}

function stripArray(
  value: unknown[],
  prefix: string,
  mapped: Set<string>,
  stopped: Set<string>,
  counts: Map<string, number>,
): unknown[] {
  const arrayPath = `${prefix}[]`
  if (!pathIsCovered(arrayPath, mapped)) {
    tally(counts, arrayPath)
    return []
  }
  if (stopped.has(arrayPath)) return value
  const kind = expectedContainer(arrayPath, mapped)
  const kept: unknown[] = []
  for (const element of value) {
    const plain = element !== null && typeof element === 'object' && !Array.isArray(element)
    if (kind === 'object' && element !== null && !plain) {
      tally(counts, arrayPath)
      continue
    }
    kept.push(
      isContainer(element) ? stripUnmapped(element, arrayPath, mapped, stopped, counts) : element,
    )
  }
  return kept
}

export function stripUnmapped(
  value: unknown,
  prefix: string,
  mapped: Set<string>,
  stopped: Set<string>,
  counts: Map<string, number>,
): unknown {
  if (Array.isArray(value)) return stripArray(value, prefix, mapped, stopped, counts)
  if (!isContainer(value)) return value
  const next: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    const path = `${prefix}.${key}`
    if (!pathIsCovered(path, mapped)) {
      tally(counts, path)
      continue
    }
    if (stopped.has(path)) {
      next[key] = child
      continue
    }
    const kind = expectedContainer(path, mapped)
    const wrong =
      child !== null &&
      kind !== undefined &&
      (kind === 'array' ? !Array.isArray(child) : typeof child !== 'object' || Array.isArray(child))
    if (wrong) {
      tally(counts, path)
      continue
    }
    if (!isContainer(child)) {
      next[key] = child
      continue
    }
    next[key] = stripUnmapped(child, path, mapped, stopped, counts)
  }
  return next
}

function dropColumns(entries: readonly MapEntry[]): Array<{ table: string; column: string }> {
  const columns: Array<{ table: string; column: string }> = []
  for (const entry of entries) {
    if (entry.unmapped !== 'drop' || entry.column === undefined) continue
    columns.push({ table: entry.table, column: entry.column })
  }
  return columns
}

function reportDropped(table: string, counts: Map<string, number>): void {
  for (const [path, count] of counts) {
    logInfo(`dropped json path ${table}.${collapsedPath(path)}`, { count })
  }
}

async function stripColumn(
  conn: SqlConn,
  entries: readonly MapEntry[],
  table: string,
  column: string,
): Promise<void> {
  const mapped = mappedPaths(entries, table)
  const stopped = stoppedPaths(entries, table)
  const counts = new Map<string, number>()
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  let after = '0'
  for (;;) {
    const rows = await queryRows(
      conn,
      `SELECT \`id\` AS id, ${jsonColumnText(columnSql)} AS doc FROM ${tableSql} WHERE \`id\` > ? AND ${columnSql} IS NOT NULL ORDER BY \`id\` LIMIT ${PAGE}`,
      [after],
    )
    for (const row of rows) await stripRow(conn, row, table, column, mapped, stopped, counts)
    const last = rows[rows.length - 1]
    if (last === undefined || rows.length < PAGE) break
    after = idText(last.id)
  }
  reportDropped(table, counts)
}

async function stripRow(
  conn: SqlConn,
  row: { id?: unknown; doc?: unknown },
  table: string,
  column: string,
  mapped: Set<string>,
  stopped: Set<string>,
  counts: Map<string, number>,
): Promise<void> {
  const id = idText(row.id)
  const doc = parseJsonCell(row.doc, table, column)
  if (!isContainer(doc)) return
  const before = JSON.stringify(doc)
  const next = stripUnmapped(doc, column, mapped, stopped, counts)
  if (JSON.stringify(next) === before) return
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  await conn.query(`UPDATE ${tableSql} SET ${columnSql} = CAST(? AS JSON) WHERE \`id\` = ?`, [
    JSON.stringify(next),
    id,
  ])
}

export async function dropUnmappedColumns(
  conn: SqlConn,
  entries: readonly MapEntry[],
): Promise<void> {
  for (const column of dropColumns(entries)) {
    await stripColumn(conn, entries, column.table, column.column)
  }
}
