import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import { quoteIdent, type SqlRow } from './liveSchema.js'
import { checkNumericObject } from './numericObject.js'
import { isSafeTable } from './tableClass.js'

const OPEN_GUARDS = new Set([
  'open_map_scalars_or_short_codes',
  'vcp_monthly_override_map',
  'option_weights_number_map',
  'subscales_number_map',
  'errors_summary_counts',
  'plain_path_segments',
])

export interface StreamConn {
  streamQuery(sql: string): AsyncIterable<SqlRow>
}

export interface JsonWalkResult {
  jsonWalkMs: number
  paths: number
}

export function parentColumn(path: string): string {
  const cut = path.search(/[.[]/)
  return cut === -1 ? path : path.slice(0, cut)
}

/**
 * mysql2 parses a JSON column before we see it. A stored JSON string arrives as a
 * JavaScript string, and a second JSON.parse throws. Read the raw text and parse once.
 */
export function jsonColumnText(quotedColumn: string): string {
  return `CAST(${quotedColumn} AS CHAR)`
}

export function jsonSelectSql(table: string, column: string): string {
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  return `SELECT ${jsonColumnText(columnSql)} AS doc FROM ${tableSql} WHERE ${columnSql} IS NOT NULL`
}

function stopPaths(entries: MapEntry[], table: string): Set<string> {
  const stopped = new Set<string>()
  for (const entry of entries) {
    if (entry.table !== table || entry.path === undefined) continue
    const open = entry.guard !== undefined && OPEN_GUARDS.has(entry.guard)
    if (entry.action === 'secrets_null' || open) stopped.add(entry.path)
  }
  return stopped
}

function mappedPaths(entries: readonly MapEntry[], table: string): Set<string> {
  const paths = new Set<string>()
  for (const entry of entries) {
    if (entry.table === table && entry.path !== undefined) paths.add(entry.path)
  }
  return paths
}

export function pathIsCovered(path: string, mapped: Set<string>): boolean {
  if (mapped.has(path)) return true
  for (const item of mapped) {
    if (item.startsWith(`${path}.`) || item.startsWith(`${path}[]`)) return true
  }
  return false
}

function notePath(
  path: string,
  seen: Set<string>,
  mapped: Set<string>,
  table: string,
  drop: boolean,
): boolean {
  if (!pathIsCovered(path, mapped)) {
    if (drop) return false
    throw new Error(`unmapped json path ${table}.${path}`)
  }
  seen.add(path)
  return true
}

function isContainer(value: unknown): value is Record<string, unknown> | unknown[] {
  return value !== null && typeof value === 'object'
}

export function expectedContainer(
  path: string,
  mapped: ReadonlySet<string>,
): 'array' | 'object' | undefined {
  let array = false
  let object = false
  for (const item of mapped) {
    if (item.startsWith(`${path}[]`)) array = true
    else if (item.startsWith(`${path}.`)) object = true
  }
  if (array) return 'array'
  if (object) return 'object'
  return undefined
}

function containerMatches(value: unknown, kind: 'array' | 'object'): boolean {
  if (kind === 'array') return Array.isArray(value)
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function rejectContainer(
  value: unknown,
  path: string,
  mapped: ReadonlySet<string>,
  table: string,
  drop: boolean,
): boolean {
  if (value === null) return false
  const kind = expectedContainer(path, mapped)
  if (kind === undefined || containerMatches(value, kind)) return false
  if (drop) return true
  throw new Error(`unexpected json type ${table}.${path}`)
}

const NO_NUMERIC = new Set<string>()

function numericObjectPaths(entries: readonly MapEntry[], table: string): Set<string> {
  const paths = new Set<string>()
  for (const entry of entries) {
    if (entry.table === table && entry.path !== undefined && entry.shape === 'numeric_object') {
      paths.add(entry.path)
    }
  }
  return paths
}

export function numericChildCovered(
  entries: readonly MapEntry[],
  table: string,
  objectPath: string,
  key: string,
): boolean {
  return pathIsCovered(`${objectPath}.${key}`, mappedPaths(entries, table))
}

function walkNumericObject(
  value: unknown,
  prefix: string,
  seen: Set<string>,
  mapped: Set<string>,
  stopped: Set<string>,
  table: string,
  numericObjects: ReadonlySet<string>,
  drop: boolean,
): void {
  checkNumericObject(value, table, prefix, (key) => pathIsCovered(`${prefix}.${key}`, mapped))
  for (const [key, child] of Object.entries(value)) {
    const path = `${prefix}.${key}`
    if (!pathIsCovered(path, mapped)) {
      seen.add(path)
      continue
    }
    if (!notePath(path, seen, mapped, table, drop)) continue
    if (stopped.has(path) || !isContainer(child)) continue
    walkDocument(child, path, seen, mapped, stopped, table, numericObjects, drop)
  }
}

export function walkDocument(
  value: unknown,
  prefix: string,
  seen: Set<string>,
  mapped: Set<string>,
  stopped: Set<string>,
  table: string,
  numericObjects: ReadonlySet<string> = NO_NUMERIC,
  drop = false,
): void {
  if (numericObjects.has(prefix)) {
    walkNumericObject(value, prefix, seen, mapped, stopped, table, numericObjects, drop)
    return
  }
  if (Array.isArray(value)) {
    const arrayPath = `${prefix}[]`
    if (!notePath(arrayPath, seen, mapped, table, drop)) return
    if (stopped.has(arrayPath)) return
    for (const element of value) {
      if (rejectContainer(element, arrayPath, mapped, table, drop)) continue
      if (isContainer(element)) {
        walkDocument(element, arrayPath, seen, mapped, stopped, table, numericObjects, drop)
      }
    }
    return
  }
  if (!isContainer(value)) return
  for (const [key, child] of Object.entries(value)) {
    const path = `${prefix}.${key}`
    if (!notePath(path, seen, mapped, table, drop)) continue
    if (stopped.has(path)) continue
    if (rejectContainer(child, path, mapped, table, drop)) continue
    if (!isContainer(child)) continue
    walkDocument(child, path, seen, mapped, stopped, table, numericObjects, drop)
  }
}

/** D5: this text column may hold non-JSON. That cell becomes SQL NULL in the write phase. */
export function unparseableBecomesNull(table: string, column: string): boolean {
  return table === 'noah_es_event' && column === 'reference_ids_json'
}

export function parseJsonCell(value: unknown, table: string, column: string): unknown {
  if (typeof value === 'string' || value instanceof Uint8Array) {
    const text = value instanceof Uint8Array ? Buffer.from(value).toString('utf8') : value
    try {
      return JSON.parse(text) as unknown
    } catch {
      if (unparseableBecomesNull(table, column)) return null
      throw new Error(`unparseable json ${table}.${column}`)
    }
  }
  return value
}

function keepParents(entries: MapEntry[]): Array<{ table: string; column: string }> {
  const wanted = new Set<string>()
  for (const entry of entries) {
    if (entry.path === undefined) continue
    wanted.add(`${entry.table}\u0000${parentColumn(entry.path)}`)
  }
  const parents: Array<{ table: string; column: string }> = []
  for (const entry of entries) {
    if (entry.action !== 'keep' || entry.column === undefined) continue
    if (!wanted.has(`${entry.table}\u0000${entry.column}`)) continue
    parents.push({ table: entry.table, column: entry.column })
  }
  return parents
}

function columnDrops(entries: readonly MapEntry[], table: string, column: string): boolean {
  return entries.some(
    (entry) => entry.table === table && entry.column === column && entry.unmapped === 'drop',
  )
}

async function walkParent(
  conn: StreamConn,
  entries: MapEntry[],
  table: string,
  column: string,
  seen: Set<string>,
): Promise<void> {
  const mapped = mappedPaths(entries, table)
  const stopped = stopPaths(entries, table)
  const numericObjects = numericObjectPaths(entries, table)
  const drop = columnDrops(entries, table, column)
  const sql = jsonSelectSql(table, column)
  for await (const row of conn.streamQuery(sql)) {
    const parsed = parseJsonCell(row.doc, table, column)
    if (numericObjects.has(column)) {
      walkDocument(parsed, column, seen, mapped, stopped, table, numericObjects, drop)
      continue
    }
    if (!isContainer(parsed)) continue
    walkDocument(parsed, column, seen, mapped, stopped, table, numericObjects, drop)
  }
}

export async function jsonPathWalk(conn: StreamConn, entries: MapEntry[]): Promise<JsonWalkResult> {
  const started = Date.now()
  const seen = new Set<string>()
  for (const parent of keepParents(entries)) {
    if (isSafeTable(entries, parent.table)) continue
    await walkParent(conn, entries, parent.table, parent.column, seen)
  }
  const jsonWalkMs = Date.now() - started
  logInfo('json path walk', { jsonWalkMs, paths: seen.size })
  return { jsonWalkMs, paths: seen.size }
}
