import { h } from '../hmac.js'
import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import {
  idText,
  queryRows,
  quoteIdent,
  textOf,
  uniqueIndexCompanions,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import type { RunProgress } from '../measure/progress.js'
import { sqlPage } from '../sql/pageSize.js'
import { forEachPage } from '../sql/paging.js'
import { assertWatermark } from '../sql/watermark.js'

export const SLUGMAP_SQL = `CREATE TABLE IF NOT EXISTS \`_sanitize_slugmap\` (
  \`domain\` VARCHAR(64) NOT NULL,
  \`old_slug\` CHAR(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  \`new_slug\` CHAR(24) NOT NULL,
  PRIMARY KEY (\`domain\`, \`old_slug\`)
)`

export type SlugHash = (domain: string, oldSlug: string, counter?: number) => string

export interface SlugRow {
  id: string
  slug: string
  tuples: string[]
}

export function pepperSlugHash(pepper: string): SlugHash {
  return (domain, oldSlug, counter) => {
    const parts =
      counter === undefined ? [domain, 'slug', oldSlug] : [domain, 'slug', oldSlug, String(counter)]
    return h(pepper, parts, 24)
  }
}

export function newSlug(pepper: string, domain: string, oldSlug: string): string {
  return pepperSlugHash(pepper)(domain, oldSlug)
}

export function slugDomain(entry: MapEntry): string {
  if (entry.remap_domain !== undefined) return entry.remap_domain
  if (entry.column === 'slug') return entry.table
  const name = entry.column ?? entry.path ?? ''
  throw new Error(`slug domain missing ${entry.table}.${name}`)
}

export function chooseSlug(
  domain: string,
  oldSlug: string,
  taken: (fake: string) => boolean,
  hash: SlugHash,
): string {
  for (let attempt = 0; attempt <= 32; attempt += 1) {
    const counter = attempt === 0 ? undefined : attempt
    const fake = hash(domain, oldSlug, counter)
    if (!taken(fake)) return fake
  }
  throw new Error(`slug collision retries exhausted for ${domain}`)
}

function tupleKeys(tuples: readonly string[], unique: boolean): string[] {
  if (!unique) return []
  return tuples.length === 0 ? [''] : [...tuples]
}

export function isFakeFree(
  fake: string,
  oldSlug: string,
  tuples: readonly string[],
  unique: boolean,
  occupancy: ReadonlyMap<string, string>,
): boolean {
  for (const tuple of tupleKeys(tuples, unique)) {
    const holder = occupancy.get(`${tuple}\u0000${fake}`)
    if (holder !== undefined && holder !== oldSlug) return false
  }
  return true
}

function seedOccupancy(occupancy: Map<string, string>, row: SlugRow, unique: boolean): void {
  for (const tuple of tupleKeys(row.tuples, unique)) {
    occupancy.set(`${tuple}\u0000${row.slug}`, row.slug)
  }
}

function claim(occupancy: Map<string, string>, row: SlugRow, fake: string, unique: boolean): void {
  for (const tuple of tupleKeys(row.tuples, unique)) {
    occupancy.delete(`${tuple}\u0000${row.slug}`)
    occupancy.set(`${tuple}\u0000${fake}`, row.slug)
  }
}

export function assignSlugValues(
  domain: string,
  rows: readonly SlugRow[],
  hash: SlugHash,
  unique: boolean,
  known: ReadonlyMap<string, string>,
  occupancy: Map<string, string>,
): Map<string, string> {
  for (const row of rows) seedOccupancy(occupancy, row, unique)
  const fresh = new Map<string, string>()
  const grouped = new Map<string, SlugRow[]>()
  for (const row of rows) {
    const list = grouped.get(row.slug)
    if (list === undefined) grouped.set(row.slug, [row])
    else list.push(row)
  }
  for (const row of rows) {
    if (grouped.get(row.slug) === undefined) continue
    const group = grouped.get(row.slug) ?? []
    grouped.delete(row.slug)
    const prior = known.get(row.slug)
    if (prior !== undefined) {
      for (const item of group) claim(occupancy, item, prior, unique)
      continue
    }
    const chosen = chooseSlug(
      domain,
      row.slug,
      (fake) => group.some((item) => !isFakeFree(fake, row.slug, item.tuples, unique, occupancy)),
      hash,
    )
    fresh.set(row.slug, chosen)
    for (const item of group) claim(occupancy, item, chosen, unique)
  }
  return fresh
}

function slugColumns(entries: readonly MapEntry[]): MapEntry[] {
  return entries.filter((entry) => entry.remap_format === 'slug' && entry.column !== undefined)
}

export function ownerFor(domain: string, entries: readonly MapEntry[]): MapEntry {
  const columns = slugColumns(entries).filter((entry) => slugDomain(entry) === domain)
  const owner =
    columns.find((entry) => entry.table === domain && entry.column === 'slug') ?? columns[0]
  if (owner === undefined) throw new Error(`slug owner missing ${domain}`)
  return owner
}

function domainsOf(entries: readonly MapEntry[]): string[] {
  const domains: string[] = []
  for (const entry of slugColumns(entries)) {
    const domain = slugDomain(entry)
    if (!domains.includes(domain)) domains.push(domain)
  }
  return domains
}

async function ensureSlugMap(conn: SqlConn): Promise<void> {
  await conn.query(SLUGMAP_SQL)
}

function rowFrom(raw: Record<string, unknown>, groups: string[][]): SlugRow {
  return {
    id: idText(raw.id),
    slug: textOf(raw.slug),
    tuples: groups.map((group) => group.map((column) => textOf(raw[column])).join('\u0000')),
  }
}

async function insertSlugRows(
  conn: SqlConn,
  domain: string,
  pairs: ReadonlyMap<string, string>,
  pageSize: number,
): Promise<void> {
  const entries = [...pairs]
  for (let start = 0; start < entries.length; start += pageSize) {
    const slice = entries.slice(start, start + pageSize)
    const marks = slice.map(() => '(?, ?, ?)').join(', ')
    const params: string[] = []
    for (const [oldSlug, next] of slice) params.push(domain, oldSlug, next)
    await conn.query(
      `INSERT INTO \`_sanitize_slugmap\` (\`domain\`, \`old_slug\`, \`new_slug\`) VALUES ${marks}`,
      params,
    )
  }
}

async function remapOwner(
  conn: SqlConn,
  schema: LiveSchema,
  entry: MapEntry,
  domain: string,
  hash: SlugHash,
  pageSize: number,
  progress?: RunProgress,
): Promise<void> {
  const column = entry.column as string
  const groups = uniqueIndexCompanions(schema, entry.table, column)
  const unique = groups.length > 0
  const known = new Map<string, string>()
  const occupancy = new Map<string, string>()
  const extras = [...new Set(groups.flat())]
  await forEachPage(
    conn,
    {
      phase: 'slug_remap',
      table: entry.table,
      column,
      select: [
        '`id` AS id',
        `${quoteIdent(column)} AS slug`,
        ...extras.map((name) => `${quoteIdent(name)} AS ${quoteIdent(name)}`),
      ].join(', '),
      where: `${quoteIdent(column)} IS NOT NULL`,
      pageSize,
      progress,
    },
    async (raw) => {
      const page = raw.map((row) => rowFrom(row, groups))
      const fresh = assignSlugValues(domain, page, hash, unique, known, occupancy)
      await insertSlugRows(conn, domain, fresh, pageSize)
      for (const [oldSlug, next] of fresh) known.set(oldSlug, next)
    },
  )
  // Every page only fills the map. One join then writes the table, as it does for a copy.
  await applySlugMap(conn, entry.table, column, domain)
}

/**
 * The map join. old_slug is utf8mb4_bin itself, so the primary key serves it (EXPLAIN: eq_ref on
 * the full key). The comparison is the same utf8mb4_bin one the join always made.
 */
function sameSlug(columnSql: string): string {
  return `m.old_slug = c.${columnSql} COLLATE utf8mb4_bin`
}

/** Writes the mapped slug into every non-NULL row of the column. A key the map lacks is left as is. */
async function applySlugMap(
  conn: SqlConn,
  tableName: string,
  column: string,
  domain: string,
): Promise<void> {
  const table = quoteIdent(tableName)
  const columnSql = quoteIdent(column)
  const same = sameSlug(columnSql)
  await conn.query(
    `UPDATE ${table} AS c JOIN \`_sanitize_slugmap\` AS m
      ON m.domain = ? AND ${same}
      SET c.${columnSql} = m.new_slug
      WHERE c.${columnSql} IS NOT NULL`,
    [domain],
  )
}

async function remapCopy(
  conn: SqlConn,
  entry: MapEntry,
  domain: string,
  hash: SlugHash,
  pageSize: number,
): Promise<void> {
  const column = entry.column as string
  const table = quoteIdent(entry.table)
  const columnSql = quoteIdent(column)
  const same = sameSlug(columnSql)
  const dangling = await queryRows(
    conn,
    `SELECT DISTINCT c.${columnSql} AS slug FROM ${table} AS c
      LEFT JOIN \`_sanitize_slugmap\` AS m ON m.domain = ? AND ${same}
      WHERE c.${columnSql} IS NOT NULL AND m.old_slug IS NULL`,
    [domain],
  )
  if (dangling.length > 0) {
    const pairs = new Map<string, string>()
    for (const row of dangling) {
      const oldSlug = textOf(row.slug)
      pairs.set(oldSlug, hash(domain, oldSlug))
    }
    await insertSlugRows(conn, domain, pairs, pageSize)
  }
  await applySlugMap(conn, entry.table, column, domain)
}

export async function slugRemap(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  pepper: string,
  runId: string,
  hash: SlugHash = pepperSlugHash(pepper),
  pageSize?: number,
  progress?: RunProgress,
): Promise<void> {
  const limit = sqlPage(pageSize)
  await assertWatermark(conn, runId)
  logInfo('slug remap')
  await ensureSlugMap(conn)
  for (const domain of domainsOf(entries)) {
    const owner = ownerFor(domain, entries)
    await remapOwner(conn, schema, owner, domain, hash, limit, progress)
    for (const entry of slugColumns(entries)) {
      if (slugDomain(entry) !== domain || entry === owner) continue
      await remapCopy(conn, entry, domain, hash, limit)
    }
  }
}
