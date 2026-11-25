import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import type { RunProgress } from '../measure/progress.js'
import { idText, queryRows, quoteIdent, type SqlConn } from '../schema-coverage/liveSchema.js'
import { jsonColumnText, parentColumn } from '../schema-coverage/jsonPathWalk.js'
import { sameJson } from '../sql/jsonSame.js'
import { sqlPage } from '../sql/pageSize.js'
import { forEachPage, updateJsonColumnPage } from '../sql/paging.js'
import { assertWatermark } from '../sql/watermark.js'
import { remapScopeKey, type IdLookup } from './composites.js'
import { pepperSlugHash, type SlugHash } from './slugRemap.js'

interface Segment {
  name: string
  array: boolean
}

export function relativeSegments(path: string): Segment[] {
  const column = parentColumn(path)
  let rest = path.slice(column.length)
  if (rest.startsWith('.')) rest = rest.slice(1)
  if (rest === '[]') return [{ name: '', array: true }]
  if (rest === '') return []
  return rest
    .split('.')
    .map((part) =>
      part.endsWith('[]') ? { name: part.slice(0, -2), array: true } : { name: part, array: false },
    )
}

function wrongType(label: string): never {
  throw new Error(`wrong json type ${label}`)
}

function rewriteArray(
  value: unknown,
  rest: Segment[],
  visit: (leaf: unknown) => unknown,
  label: string,
): unknown[] {
  if (!Array.isArray(value)) wrongType(label)
  return value.map((element) => {
    if (element === null) return null
    if (rest.length === 0) return visit(element)
    return rewriteNode(element, rest, visit, label)
  })
}

function rewriteNode(
  value: unknown,
  segments: Segment[],
  visit: (leaf: unknown) => unknown,
  label: string,
): unknown {
  const head = segments[0]
  if (head === undefined) return visit(value)
  if (head.name === '' && head.array) return rewriteArray(value, segments.slice(1), visit, label)
  if (value === null || typeof value !== 'object' || Array.isArray(value)) wrongType(label)
  const record = value as Record<string, unknown>
  if (!Object.prototype.hasOwnProperty.call(record, head.name)) return value
  const child = record[head.name]
  if (child === null) return value
  const rest = segments.slice(1)
  if (head.array) {
    record[head.name] = rewriteArray(child, rest, visit, label)
    return value
  }
  record[head.name] = rest.length === 0 ? visit(child) : rewriteNode(child, rest, visit, label)
  return value
}

export function rewriteAtPath(
  value: unknown,
  path: string,
  visit: (leaf: unknown) => unknown,
  label: string,
): unknown {
  const cloned = JSON.parse(JSON.stringify(value)) as unknown
  return rewriteNode(cloned, relativeSegments(path), visit, label)
}

function leafSlug(
  leaf: unknown,
  domain: string,
  slugs: Map<string, string>,
  hash: SlugHash,
  label: string,
): string {
  if (typeof leaf !== 'string') wrongType(label)
  return slugs.get(leaf) ?? hash(domain, leaf)
}

function leafInt(
  leaf: unknown,
  domain: string,
  ids: Map<string, Map<string, string>>,
  label: string,
): number {
  if (typeof leaf !== 'number' || !Number.isInteger(leaf)) wrongType(label)
  const next = ids.get(domain)?.get(String(leaf))
  if (next === undefined) throw new Error(`dangling id ${label}`)
  return Number(next)
}

function visitFor(
  entry: MapEntry,
  ids: Map<string, Map<string, string>>,
  slugs: Map<string, Map<string, string>>,
  hash: SlugHash,
  lookup: IdLookup,
): (leaf: unknown) => unknown {
  const label = `${entry.table}.${entry.path as string}`
  const domain = entry.remap_domain ?? ''
  if (entry.remap_format === 'slug') {
    return (leaf) => leafSlug(leaf, domain, slugs.get(domain) ?? new Map(), hash, label)
  }
  if (entry.remap_format === 'surrogate_int') return (leaf) => leafInt(leaf, domain, ids, label)
  if (entry.remap_format === 'scope_key') {
    return (leaf) => {
      if (typeof leaf !== 'string') wrongType(label)
      return remapScopeKey(leaf, lookup, label)
    }
  }
  throw new Error(`json remap format ${entry.remap_format ?? 'missing'} ${label}`)
}

async function loadDomain(
  conn: SqlConn,
  domain: string,
  sql: string,
  key: string,
  value: string,
): Promise<Map<string, string>> {
  const rows = await queryRows(conn, sql, [domain])
  const mapped = new Map<string, string>()
  for (const row of rows) mapped.set(String(row[key]).trimEnd(), String(row[value]).trimEnd())
  return mapped
}

function parseDoc(value: unknown, label: string): unknown {
  if (typeof value !== 'string' && !(value instanceof Uint8Array)) return value
  const text = value instanceof Uint8Array ? Buffer.from(value).toString('utf8') : value
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new Error(`unparseable json ${label}`)
  }
}

interface PathVisit {
  entry: MapEntry
  visit: (leaf: unknown) => unknown
}

/** One pass per (table, column). Every path in the column is applied to a row before it is written. */
async function rewriteColumn(
  conn: SqlConn,
  table: string,
  column: string,
  visits: readonly PathVisit[],
  pageSize: number,
  progress?: RunProgress,
): Promise<void> {
  const columnSql = quoteIdent(column)
  await forEachPage(
    conn,
    {
      phase: 'json_path_remap',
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
        let next = parseDoc(row.doc, `${table}.${column}`)
        for (const { entry, visit } of visits) {
          const path = entry.path as string
          next = rewriteAtPath(next, path, visit, `${table}.${path}`)
        }
        if (!sameJson(row.doc, next))
          writes.push({ id: idText(row.id), value: JSON.stringify(next) })
      }
      await updateJsonColumnPage(conn, table, column, writes)
    },
  )
}

const IDMAP_SQL =
  'SELECT `old_id` AS k, `new_id` AS v FROM `_sanitize_idmap` WHERE `table_name` = ?'
const SLUGMAP_SQL =
  'SELECT `old_slug` AS k, `new_slug` AS v FROM `_sanitize_slugmap` WHERE `domain` = ?'
const SCOPE_DOMAINS = ['org', 'location', 'operating_unit']

async function loadMaps(
  conn: SqlConn,
  paths: readonly MapEntry[],
): Promise<{ ids: Map<string, Map<string, string>>; slugs: Map<string, Map<string, string>> }> {
  const ids = new Map<string, Map<string, string>>()
  const slugs = new Map<string, Map<string, string>>()
  for (const entry of paths) {
    const domain = entry.remap_domain
    if (domain === undefined) continue
    if (entry.remap_format === 'surrogate_int' && !ids.has(domain)) {
      ids.set(domain, await loadDomain(conn, domain, IDMAP_SQL, 'k', 'v'))
    }
    if (entry.remap_format === 'slug' && !slugs.has(domain)) {
      slugs.set(domain, await loadDomain(conn, domain, SLUGMAP_SQL, 'k', 'v'))
    }
  }
  for (const domain of SCOPE_DOMAINS) {
    if (!ids.has(domain)) ids.set(domain, await loadDomain(conn, domain, IDMAP_SQL, 'k', 'v'))
  }
  return { ids, slugs }
}

export async function jsonPathRemap(
  conn: SqlConn,
  entries: readonly MapEntry[],
  pepper: string,
  runId: string,
  hash: SlugHash = pepperSlugHash(pepper),
  pageSize?: number,
  progress?: RunProgress,
): Promise<void> {
  const limit = sqlPage(pageSize)
  await assertWatermark(conn, runId)
  logInfo('json path remap')
  const paths = entries.filter(
    (entry) => entry.path !== undefined && entry.action === 'structural_remap',
  )
  const { ids: idCache, slugs: slugCache } = await loadMaps(conn, paths)
  const lookup: IdLookup = (domain, oldId) => idCache.get(domain)?.get(oldId)
  const columns = new Map<string, { table: string; column: string; visits: PathVisit[] }>()
  for (const entry of paths) {
    const column = parentColumn(entry.path as string)
    const key = `${entry.table}\u0000${column}`
    const visit = visitFor(entry, idCache, slugCache, hash, lookup)
    const group = columns.get(key)
    if (group === undefined)
      columns.set(key, { table: entry.table, column, visits: [{ entry, visit }] })
    else group.visits.push({ entry, visit })
  }
  for (const group of columns.values()) {
    await rewriteColumn(conn, group.table, group.column, group.visits, limit, progress)
  }
}
