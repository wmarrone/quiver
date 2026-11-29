import type { MapEntry } from '../map/mapSchema.js'
import type { PackSource } from '../pack/packDump.js'
import { logInfo } from '../log.js'
import { orphanAbort, orphanAction, orphanLimit, type OrphanTally } from './orphanPolicy.js'
import {
  columnOn,
  idText,
  queryRows,
  quoteIdent,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import type { RunProgress } from '../measure/progress.js'
import { updateColumnPage } from '../sql/batchUpdate.js'
import { sqlPage } from '../sql/pageSize.js'
import { forEachPage } from '../sql/paging.js'
import { assertWatermark } from '../sql/watermark.js'
import { pepperSlugHash, type SlugHash } from './slugRemap.js'
import { remapTriggerKeys } from './compositesSql.js'
import { distinctValues, replaceValues } from '../sql/valueMap.js'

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

function triggerWhere(prefix: string, domain: string): string {
  const start = prefix.length + 1
  return `\`trigger_key\` LIKE '${prefix}%' AND SUBSTRING(\`trigger_key\`, ${start}) REGEXP '^[0-9]+$' AND CAST(SUBSTRING(\`trigger_key\`, ${start}) AS UNSIGNED) NOT IN (SELECT \`old_id\` FROM \`_sanitize_idmap\` WHERE \`table_name\` = '${domain}')`
}

async function triggerCount(conn: SqlConn, table: string, where: string): Promise<number> {
  const rows = await queryRows(
    conn,
    `SELECT COUNT(*) AS orphan_count FROM ${quoteIdent(table)} WHERE ${where}`,
  )
  const value = rows[0]?.orphan_count
  return typeof value === 'number' ? value : Number(value ?? 0)
}

async function clearTriggerOrphans(
  conn: SqlConn,
  entry: MapEntry,
  source: PackSource,
  schema: LiveSchema | undefined,
): Promise<OrphanTally | undefined> {
  if (entry.remap_format !== 'trigger_key' || entry.column === undefined) return undefined
  const parts = [triggerWhere('visit:', 'cdr_visit'), triggerWhere('device:', 'cdr_patient_device')]
  let count = 0
  for (const where of parts) count += await triggerCount(conn, entry.table, where)
  const rows = await triggerCount(conn, entry.table, '1 = 1')
  const action = orphanAction(entry, source, false)
  if (count > orphanLimit(entry, rows)) orphanAbort(entry.table, entry.column, count)
  if (action === 'fail' && count > 0) orphanAbort(entry.table, entry.column, count)
  if (count === 0 || action === 'fail') return undefined
  const live = schema === undefined ? undefined : columnOn(schema, entry.table, entry.column)
  if (action === 'clear' && live !== undefined && !live.nullable) {
    throw new Error(`clear on required column ${entry.table}.${entry.column}`)
  }
  const sql =
    action === 'clear'
      ? `UPDATE ${quoteIdent(entry.table)} SET ${quoteIdent(entry.column)} = NULL WHERE `
      : `DELETE FROM ${quoteIdent(entry.table)} WHERE `
  for (const where of parts) await conn.query(sql + where)
  logInfo(`orphan foreign key ${entry.table}.${entry.column}`, { count })
  return {
    table: entry.table,
    column: entry.column,
    cleared: action === 'clear' ? count : 0,
    deleted: action === 'delete_row' ? count : 0,
  }
}

async function rewriteColumn(
  conn: SqlConn,
  entry: MapEntry,
  lookup: IdLookup,
  slugOf: (slug: string) => string,
  pageSize: number,
  progress?: RunProgress,
): Promise<void> {
  const column = entry.column as string
  const columnSql = quoteIdent(column)
  await forEachPage(
    conn,
    {
      phase: 'composite',
      table: entry.table,
      column,
      select: `\`id\` AS id, ${columnSql} AS value`,
      where: `${columnSql} IS NOT NULL`,
      pageSize,
      progress,
    },
    async (rows) => {
      const writes: { id: string; value: unknown }[] = []
      for (const row of rows) {
        const next = columnValue(entry, row.value, lookup, slugOf)
        if (entry.remap_format === 'trigger_key' && next === null) {
          orphanAbort(entry.table, column, 1)
        }
        if (next !== row.value) writes.push({ id: idText(row.id), value: next })
      }
      await updateColumnPage(
        async (sql, params) => {
          await conn.query(sql, [...params])
        },
        entry.table,
        column,
        'id',
        writes,
      )
    },
  )
}

/** The distinct values of a low-cardinality key, remapped in code and applied by one join. */
async function remapDistinct(
  conn: SqlConn,
  entry: MapEntry,
  lookup: IdLookup,
  slugOf: (slug: string) => string,
): Promise<void> {
  const target = { table: entry.table, column: entry.column as string }
  const pairs: [string, string][] = []
  for (const value of await distinctValues(conn, target)) {
    const next = columnValue(entry, value, lookup, slugOf)
    if (typeof next === 'string' && next !== value) pairs.push([value, next])
  }
  await replaceValues(conn, target, pairs)
}

async function rewriteEntry(
  conn: SqlConn,
  entry: MapEntry,
  lookup: IdLookup,
  slugOf: (slug: string) => string,
  pageSize: number,
  progress?: RunProgress,
): Promise<void> {
  if (entry.remap_format === 'trigger_key') {
    await remapTriggerKeys(conn, entry.table, entry.column as string)
  } else if (entry.remap_format === 'idempotency_key') {
    await rewriteColumn(conn, entry, lookup, slugOf, pageSize, progress)
  } else {
    await remapDistinct(conn, entry, lookup, slugOf)
  }
}

export async function applyComposites(
  conn: SqlConn,
  entries: readonly MapEntry[],
  pepper: string,
  runId: string,
  hash: SlugHash = pepperSlugHash(pepper),
  source: PackSource = 'prod-clone',
  schema?: LiveSchema,
  pageSize?: number,
  progress?: RunProgress,
): Promise<OrphanTally[]> {
  const limit = sqlPage(pageSize)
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
  // The visit and device maps are not read here. The trigger key joins them in SQL.
  const domains = ['org', 'location', 'operating_unit', 'cdr_ingestion_run']
  for (const domain of domains) cache.set(domain, await loadIds(conn, domain))
  slugCache.set('noah_es_connection', await loadSlugs(conn, 'noah_es_connection'))
  const tallies: OrphanTally[] = []
  for (const entry of columns) {
    const tally = await clearTriggerOrphans(conn, entry, source, schema)
    if (tally !== undefined) tallies.push(tally)
    await rewriteEntry(conn, entry, lookup, slugOf, limit, progress)
  }
  return tallies
}
