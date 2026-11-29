import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import { capJsonKeyDrops, type JsonKeyDrop } from './jsonDropWarning.js'
import { idText, quoteIdent, type SqlConn } from './liveSchema.js'
import type { RunProgress } from '../measure/progress.js'
import { sqlPage } from '../sql/pageSize.js'
import { forEachPage, updateJsonColumnPage } from '../sql/paging.js'
import { expectedContainer, jsonColumnText, parseJsonCell, pathIsCovered } from './jsonPathWalk.js'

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
    tally(counts, `${prefix}.<other>`)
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
      tally(counts, `${prefix}.<other>`)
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

export function unmappedDropColumns(
  entries: readonly MapEntry[],
): Array<{ table: string; column: string }> {
  const columns: Array<{ table: string; column: string }> = []
  for (const entry of entries) {
    if (entry.unmapped !== 'drop' || entry.column === undefined) continue
    columns.push({ table: entry.table, column: entry.column })
  }
  return columns
}

function reportDropped(drops: readonly JsonKeyDrop[]): void {
  for (const drop of drops) {
    logInfo(`dropped json path ${drop.table}.${drop.path}`, { count: drop.count })
  }
}

async function stripColumn(
  conn: SqlConn,
  entries: readonly MapEntry[],
  table: string,
  column: string,
  pageSize: number,
  progress?: RunProgress,
): Promise<JsonKeyDrop[]> {
  const mapped = mappedPaths(entries, table)
  const stopped = stoppedPaths(entries, table)
  const counts = new Map<string, number>()
  const columnSql = quoteIdent(column)
  await forEachPage(
    conn,
    {
      phase: 'json_writes',
      table,
      column,
      select: `\`id\` AS id, ${jsonColumnText(columnSql)} AS doc`,
      where: `${columnSql} IS NOT NULL`,
      pageSize,
      progress,
    },
    async (rows) => {
      const writes: { id: string; value: string | null }[] = []
      for (const row of rows) {
        const next = strippedRow(row, table, column, mapped, stopped, counts)
        if (next !== undefined) writes.push({ id: idText(row.id), value: next })
      }
      await updateJsonColumnPage(conn, table, column, writes)
    },
  )
  const drops = capJsonKeyDrops(table, column, counts)
  reportDropped(drops)
  return drops
}

/** The serialized document to write, or undefined when stripping changed nothing. */
function strippedRow(
  row: { id?: unknown; doc?: unknown },
  table: string,
  column: string,
  mapped: Set<string>,
  stopped: Set<string>,
  counts: Map<string, number>,
): string | undefined {
  const doc = parseJsonCell(row.doc, table, column)
  if (!isContainer(doc)) return undefined
  const before = JSON.stringify(doc)
  const next = stripUnmapped(doc, column, mapped, stopped, counts)
  const after = JSON.stringify(next)
  return after === before ? undefined : after
}

/** The unmapped-key drop for one table's columns, in map order. */
export async function dropUnmappedTable(
  conn: SqlConn,
  entries: readonly MapEntry[],
  table: string,
  pageSize?: number,
  progress?: RunProgress,
): Promise<JsonKeyDrop[]> {
  const limit = sqlPage(pageSize)
  const drops: JsonKeyDrop[] = []
  for (const column of unmappedDropColumns(entries)) {
    if (column.table !== table) continue
    drops.push(...(await stripColumn(conn, entries, column.table, column.column, limit, progress)))
  }
  return drops
}

export async function dropUnmappedColumns(
  conn: SqlConn,
  entries: readonly MapEntry[],
  pageSize?: number,
  progress?: RunProgress,
): Promise<JsonKeyDrop[]> {
  const drops: JsonKeyDrop[] = []
  for (const column of unmappedDropColumns(entries)) {
    drops.push(...(await dropUnmappedTable(conn, entries, column.table, pageSize, progress)))
  }
  return drops
}
