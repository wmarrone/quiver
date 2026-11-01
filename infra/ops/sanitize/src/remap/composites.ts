import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import { idText, queryRows, quoteIdent, type SqlConn } from '../schema-coverage/liveSchema.js'
import { assertWatermark } from '../sql/watermark.js'
import { pepperSlugHash, type SlugHash } from './slugRemap.js'

export type IdLookup = (domain: string, oldId: string) => string | undefined

function mappedId(domain: string, id: string, lookup: IdLookup, label: string): string {
  const next = lookup(domain, id)
  if (next === undefined) throw new Error(`dangling id ${label}`)
  return next
}

export function remapScopeKey(
  value: string | null,
  lookup: IdLookup,
  label: string,
): string | null {
  if (value === null) return null
  const orgOnly = /^org:(\d+)$/.exec(value)
  if (orgOnly?.[1] !== undefined) return `org:${mappedId('org', orgOnly[1], lookup, label)}`
  const located = /^org:(\d+):loc:(\d+)$/.exec(value)
  if (located?.[1] !== undefined && located[2] !== undefined) {
    const org = mappedId('org', located[1], lookup, label)
    const location = mappedId('location', located[2], lookup, label)
    return `org:${org}:loc:${location}`
  }
  const unit = /^org:(\d+):ou:(\d+)$/.exec(value)
  if (unit?.[1] !== undefined && unit[2] !== undefined) {
    const org = mappedId('org', unit[1], lookup, label)
    const operating = mappedId('operating_unit', unit[2], lookup, label)
    return `org:${org}:ou:${operating}`
  }
  const open = /^org:(\d+):unattributed$/.exec(value)
  if (open?.[1] !== undefined) return `org:${mappedId('org', open[1], lookup, label)}:unattributed`
  throw new Error(`scope_key mismatch ${label}`)
}

export function remapTriggerKey(
  value: string | null,
  lookup: IdLookup,
  label: string,
): string | null {
  if (value === null) return null
  const visit = /^visit:(\d+)$/.exec(value)
  if (visit?.[1] !== undefined) {
    const next = lookup('cdr_visit', visit[1])
    return next === undefined ? null : `visit:${next}`
  }
  const device = /^device:(\d+)$/.exec(value)
  if (device?.[1] !== undefined) {
    const next = lookup('cdr_patient_device', device[1])
    return next === undefined ? null : `device:${next}`
  }
  throw new Error(`trigger_key mismatch ${label}`)
}

export function parseIdempotency(
  value: string,
): { slug: string; tenantId: string; hash: string; reconnect: string } | null {
  const reconnectMatch = /-r(\d+)$/.exec(value)
  const reconnect = reconnectMatch?.[0] ?? ''
  const body = reconnect === '' ? value : value.slice(0, -reconnect.length)
  const hashMatch = /-([0-9a-f]{12})$/.exec(body)
  if (hashMatch === null) return null
  const prefix = 'noah-es-'
  const middle = body.slice(0, -hashMatch[0].length)
  if (!middle.startsWith(prefix)) return null
  const rest = middle.slice(prefix.length)
  if (!/^[a-z0-9]{24}-/.test(rest)) return null
  const tenantId = rest.slice(25)
  if (tenantId.length === 0) return null
  return { slug: rest.slice(0, 24), tenantId, hash: hashMatch[1], reconnect }
}

export function remapIdempotencyKey(
  value: string | null,
  slugOf: (slug: string) => string,
): string | null {
  if (value === null) return null
  const parsed = parseIdempotency(value)
  if (parsed === null) return null
  return `noah-es-${slugOf(parsed.slug)}-${parsed.tenantId}-${parsed.hash}${parsed.reconnect}`
}

export function remapRunId(value: string | null, lookup: IdLookup, label: string): string | null {
  if (value === null) return null
  if (!/^[0-9]+$/.test(value)) throw new Error(`run_id is not a decimal id ${label}`)
  return mappedId('cdr_ingestion_run', value, lookup, label)
}

async function loadIds(conn: SqlConn, domain: string): Promise<Map<string, string>> {
  const rows = await queryRows(
    conn,
    'SELECT `old_id` AS old_id, `new_id` AS new_id FROM `_sanitize_idmap` WHERE `table_name` = ?',
    [domain],
  )
  const mapped = new Map<string, string>()
  for (const row of rows) mapped.set(idText(row.old_id), idText(row.new_id))
  return mapped
}

async function loadSlugs(conn: SqlConn, domain: string): Promise<Map<string, string>> {
  const rows = await queryRows(
    conn,
    'SELECT `old_slug` AS old_slug, `new_slug` AS new_slug FROM `_sanitize_slugmap` WHERE `domain` = ?',
    [domain],
  )
  const mapped = new Map<string, string>()
  for (const row of rows) {
    mapped.set(String(row.old_slug).trimEnd(), String(row.new_slug).trimEnd())
  }
  return mapped
}

function columnValue(
  entry: MapEntry,
  raw: unknown,
  lookup: IdLookup,
  slugOf: (slug: string) => string,
): unknown {
  const label = `${entry.table}.${entry.column as string}`
  if (raw === null) return null
  const text = typeof raw === 'string' ? raw : String(raw)
  if (entry.remap_format === 'scope_key') return remapScopeKey(text, lookup, label)
  if (entry.remap_format === 'trigger_key') return remapTriggerKey(text, lookup, label)
  if (entry.remap_format === 'idempotency_key') return remapIdempotencyKey(text, slugOf)
  return remapRunId(text, lookup, label)
}

async function rewriteColumn(
  conn: SqlConn,
  entry: MapEntry,
  lookup: IdLookup,
  slugOf: (slug: string) => string,
): Promise<void> {
  const column = entry.column as string
  const table = quoteIdent(entry.table)
  const columnSql = quoteIdent(column)
  const rows = await queryRows(
    conn,
    `SELECT \`id\` AS id, ${columnSql} AS value FROM ${table} WHERE ${columnSql} IS NOT NULL`,
  )
  for (const row of rows) {
    const next = columnValue(entry, row.value, lookup, slugOf)
    await conn.query(`UPDATE ${table} SET ${columnSql} = ? WHERE \`id\` = ?`, [
      next,
      idText(row.id),
    ])
  }
}

export async function applyComposites(
  conn: SqlConn,
  entries: readonly MapEntry[],
  pepper: string,
  runId: string,
  hash: SlugHash = pepperSlugHash(pepper),
): Promise<void> {
  await assertWatermark(conn, runId)
  logInfo('composite remap')
  const cache = new Map<string, Map<string, string>>()
  const lookup: IdLookup = (domain, oldId) => cache.get(domain)?.get(oldId)
  const slugCache = new Map<string, Map<string, string>>()
  const slugOf = (slug: string): string => {
    const known = slugCache.get('noah_es_connection')?.get(slug)
    return known ?? hash('noah_es_connection', slug)
  }
  const formats = new Set(['scope_key', 'trigger_key', 'idempotency_key', 'run_id'])
  const columns = entries.filter(
    (entry) =>
      entry.column !== undefined &&
      entry.remap_format !== undefined &&
      formats.has(entry.remap_format),
  )
  const domains = [
    'org',
    'location',
    'operating_unit',
    'cdr_visit',
    'cdr_patient_device',
    'cdr_ingestion_run',
  ]
  for (const domain of domains) cache.set(domain, await loadIds(conn, domain))
  slugCache.set('noah_es_connection', await loadSlugs(conn, 'noah_es_connection'))
  for (const entry of columns) await rewriteColumn(conn, entry, lookup, slugOf)
}
