import { requireClassB } from '../badValues/classB.js'
import type { MapEntry } from '../map/mapSchema.js'
import { jsonSelectSql, parseJsonCell, pathIsCovered, type StreamConn } from './jsonPathWalk.js'
import type { LiveSchema } from './liveSchema.js'
import { isSafeTable } from './tableClass.js'

const IDENTIFIER_KEY = /^(?:id|slug|scopeKey)$|(?:Ids|Slugs|_ids|_slugs|Id|Slug|_id|_slug)$/

function identifierKey(name: string): boolean {
  return IDENTIFIER_KEY.test(name)
}

function secretsColumn(entries: readonly MapEntry[], table: string, column: string): boolean {
  return entries.some(
    (entry) => entry.table === table && entry.column === column && entry.action === 'secrets_null',
  )
}

function jsonKind(dataType: string): 'json' | 'text' | undefined {
  if (dataType === 'json') return 'json'
  if (
    dataType === 'text' ||
    dataType === 'tinytext' ||
    dataType === 'mediumtext' ||
    dataType === 'longtext'
  ) {
    return 'text'
  }
  return undefined
}

function parsedText(value: unknown): unknown {
  if (typeof value !== 'string' && !(value instanceof Uint8Array)) return value
  const text = value instanceof Uint8Array ? Buffer.from(value).toString('utf8') : value
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

function mappedPaths(entries: readonly MapEntry[], table: string): Set<string> {
  const paths = new Set<string>()
  for (const entry of entries) {
    if (entry.table === table && entry.path !== undefined) paths.add(entry.path)
  }
  return paths
}

function walkValue(value: unknown, path: string, mapped: Set<string>, table: string): void {
  if (Array.isArray(value)) {
    for (const element of value) walkValue(element, `${path}[]`, mapped, table)
    return
  }
  if (value === null || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value)) {
    const next = `${path}.${key}`
    if (identifierKey(key) && !pathIsCovered(next, mapped)) {
      requireClassB('json_id_path')
      throw new Error(`unmapped json path ${table}.${next}`)
    }
    walkValue(child, next, mapped, table)
  }
}

async function walkColumn(
  conn: StreamConn,
  entries: readonly MapEntry[],
  table: string,
  column: string,
  kind: 'json' | 'text',
): Promise<void> {
  const mapped = mappedPaths(entries, table)
  for await (const row of conn.streamQuery(jsonSelectSql(table, column))) {
    const parsed = kind === 'json' ? parseJsonCell(row.doc, table, column) : parsedText(row.doc)
    if (parsed === undefined) continue
    walkValue(parsed, column, mapped, table)
  }
}

export async function assertSafeJsonIds(
  conn: StreamConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
): Promise<void> {
  for (const column of schema.columns) {
    const kind = jsonKind(column.dataType)
    if (kind === undefined) continue
    if (!isSafeTable(entries, column.table)) continue
    if (secretsColumn(entries, column.table, column.column)) continue
    await walkColumn(conn, entries, column.table, column.column, kind)
  }
}
