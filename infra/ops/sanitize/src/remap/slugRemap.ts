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
import { assertWatermark } from '../sql/watermark.js'

const BATCH = 5000

export const SLUGMAP_SQL = `CREATE TABLE IF NOT EXISTS \`_sanitize_slugmap\` (
  \`domain\` VARCHAR(64) NOT NULL,
  \`old_slug\` CHAR(24) NOT NULL,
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
  const seen = new Set<string>()
  for (const row of rows) {
    if (seen.has(row.slug)) continue
    seen.add(row.slug)
    const group = rows.filter((item) => item.slug === row.slug)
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

async function readOwnerPage(
  conn: SqlConn,
  table: string,
  column: string,
  groups: string[][],
  afterId: string,
): Promise<SlugRow[]> {
  const extras = [...new Set(groups.flat())]
  const select = [
    '`id` AS id',
    `${quoteIdent(column)} AS slug`,
    ...extras.map((name) => `${quoteIdent(name)} AS ${quoteIdent(name)}`),
  ]
  const sql = `SELECT ${select.join(', ')} FROM ${quoteIdent(table)}
    WHERE ${quoteIdent(column)} IS NOT NULL AND \`id\` > ? ORDER BY \`id\` LIMIT ${BATCH}`
  const rows = await queryRows(conn, sql, [afterId])
  return rows.map((row) => rowFrom(row, groups))
}

async function updateSlug(
  conn: SqlConn,
  table: string,
  column: string,
  id: string,
  slug: string,
): Promise<void> {
  await conn.query(`UPDATE ${quoteIdent(table)} SET ${quoteIdent(column)} = ? WHERE \`id\` = ?`, [
    slug,
    id,
  ])
}

async function insertSlugRows(
  conn: SqlConn,
  domain: string,
  pairs: ReadonlyMap<string, string>,
): Promise<void> {
  const entries = [...pairs]
  for (let start = 0; start < entries.length; start += BATCH) {
    const slice = entries.slice(start, start + BATCH)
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
): Promise<void> {
  const column = entry.column as string
  const groups = uniqueIndexCompanions(schema, entry.table, column)
  const unique = groups.length > 0
  const known = new Map<string, string>()
  const occupancy = new Map<string, string>()
  let afterId = '0'
  for (;;) {
    const page = await readOwnerPage(conn, entry.table, column, groups, afterId)
    if (page.length === 0) return
    const fresh = assignSlugValues(domain, page, hash, unique, known, occupancy)
    for (const row of page) {
      const next = fresh.get(row.slug) ?? known.get(row.slug)
      await updateSlug(conn, entry.table, column, row.id, next as string)
    }
    await insertSlugRows(conn, domain, fresh)
    for (const [oldSlug, next] of fresh) known.set(oldSlug, next)
    afterId = page[page.length - 1]!.id
  }
}

async function remapCopy(
  conn: SqlConn,
  entry: MapEntry,
  domain: string,
  hash: SlugHash,
): Promise<void> {
  const column = entry.column as string
  const table = quoteIdent(entry.table)
  const columnSql = quoteIdent(column)
  const same = `m.old_slug COLLATE utf8mb4_bin = c.${columnSql} COLLATE utf8mb4_bin`
  const dangling = await queryRows(
    conn,
    `SELECT DISTINCT c.${columnSql} AS slug FROM ${table} AS c
      LEFT JOIN \`_sanitize_slugmap\` AS m ON m.domain = ? AND ${same}
      WHERE c.${columnSql} IS NOT NULL AND m.old_slug IS NULL`,
    [domain],
  )
  await conn.query(
    `UPDATE ${table} AS c JOIN \`_sanitize_slugmap\` AS m
      ON m.domain = ? AND ${same}
      SET c.${columnSql} = m.new_slug
      WHERE c.${columnSql} IS NOT NULL`,
    [domain],
  )
  for (const row of dangling) {
    const oldSlug = textOf(row.slug)
    await conn.query(
      `UPDATE ${table} SET ${columnSql} = ? WHERE ${columnSql} COLLATE utf8mb4_bin = ?`,
      [hash(domain, oldSlug), oldSlug],
    )
  }
}

export async function slugRemap(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  pepper: string,
  runId: string,
  hash: SlugHash = pepperSlugHash(pepper),
): Promise<void> {
  await assertWatermark(conn, runId)
  logInfo('slug remap')
  await ensureSlugMap(conn)
  for (const domain of domainsOf(entries)) {
    const owner = ownerFor(domain, entries)
    await remapOwner(conn, schema, owner, domain, hash)
    for (const entry of slugColumns(entries)) {
      if (slugDomain(entry) !== domain || entry === owner) continue
      await remapCopy(conn, entry, domain, hash)
    }
  }
}
