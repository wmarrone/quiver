import { requireClassB } from '../badValues/classB.js'
import type { AuditResourceRule, MapEntry } from '../map/mapSchema.js'
import type { PackSource } from '../pack/packDump.js'
import { logInfo } from '../log.js'
import {
  foreignKeyFor,
  idText,
  liveTables,
  queryRows,
  quoteIdent,
  textOf,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import { assertWatermark } from '../sql/watermark.js'
import { ensureIdMap, permutationOf, permutationTables } from './assignSurrogates.js'
import {
  emptyMapAbort,
  orphanAbort,
  orphanAction,
  orphanLimit,
  rejectClear,
  type OrphanTally,
} from './orphanPolicy.js'
import {
  AUDIT_RESOURCE_DOMAINS,
  DOCUMENT_HOST_CODEBOOK,
  EXTERNAL_CREDENTIAL_HOST_CODEBOOK,
} from './codebooks.js'

export function hostDomain(remapDomain: string, code: number): string {
  if (remapDomain !== 'document_host' && remapDomain !== 'external_credential_host') {
    throw new Error(`unknown host codebook ${remapDomain}`)
  }
  const book =
    remapDomain === 'document_host' ? DOCUMENT_HOST_CODEBOOK : EXTERNAL_CREDENTIAL_HOST_CODEBOOK
  const domain = book[code]
  if (domain === undefined) {
    requireClassB('host_type')
    throw new Error(`unknown host_type ${code} on ${remapDomain}`)
  }
  return domain
}

export function auditDomain(resourceType: string): string {
  return AUDIT_RESOURCE_DOMAINS[resourceType] ?? 'audit_unlisted'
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

async function mappedResource(
  conn: SqlConn,
  cache: Map<string, Map<string, string>>,
  unlistedMap: Map<string, string>,
  domain: string,
  oldId: string,
): Promise<string | undefined> {
  if (domain === 'audit_unlisted') return unlistedMap.get(oldId)
  let ids = cache.get(domain)
  if (ids === undefined) {
    ids = await loadIds(conn, domain)
    cache.set(domain, ids)
  }
  return ids.get(oldId)
}

interface PolyScope {
  source: PackSource
  live: ReadonlySet<string>
  permuted: ReadonlySet<string>
  rows: number
}

function missingDomain(scope: PolyScope, domain: string, loaded: number): boolean {
  return loaded === 0 && scope.live.has(domain) && !scope.permuted.has(domain)
}

interface ResourceRules {
  zero: boolean
  keep: ReadonlySet<string>
  deleted: ReadonlySet<string>
  byType: ReadonlyMap<string, readonly AuditResourceRule[]>
}

function resourceRules(
  entries: readonly MapEntry[],
  rules: readonly AuditResourceRule[],
): ResourceRules {
  const keep = new Set<string>()
  const byType = new Map<string, AuditResourceRule[]>()
  let zero = false
  for (const rule of rules) {
    if (rule.when_value === 'zero') {
      zero = true
      continue
    }
    const type = rule.resource_type
    if (type === undefined) continue
    if (rule.action === 'keep') {
      keep.add(type)
      continue
    }
    const list = byType.get(type)
    if (list === undefined) byType.set(type, [rule])
    else list.push(rule)
  }
  const deleted = new Set<string>()
  for (const entry of entries) {
    if (entry.class === 'delete_rows' && entry.column === undefined && entry.path === undefined) {
      deleted.add(entry.table)
    }
  }
  return { zero, keep, deleted, byType }
}

function actionOf(row: Record<string, unknown>): string | undefined {
  if (row.action === undefined) return undefined
  return textOf(row.action)
}

function lookupRule(
  type: string,
  action: string | undefined,
  rules: ResourceRules,
): AuditResourceRule | undefined {
  const list = rules.byType.get(type)
  if (list === undefined) return undefined
  if (action !== undefined) {
    const named = list.find((rule) => rule.when_action === action)
    if (named !== undefined) return named
  }
  return list.find((rule) => rule.when_action === undefined)
}

function rowKind(
  row: Record<string, unknown>,
  rules: ResourceRules,
): 'keep' | 'clear' | 'lookup' | 'map' {
  const type = textOf(row.resource_type)
  if (rules.deleted.has(type) || rules.deleted.has(auditDomain(type))) return 'clear'
  if (rules.zero && idText(row.resource_id) === '0') return 'keep'
  if (rules.keep.has(type)) return 'keep'
  if (lookupRule(type, actionOf(row), rules) !== undefined) return 'lookup'
  return 'map'
}

function orphanDecision(
  entry: MapEntry,
  scope: PolyScope,
  count: number,
  hasForeignKey: boolean,
): 'clear' | 'delete_row' | 'none' {
  const action = orphanAction(entry, scope.source, hasForeignKey)
  const column = entry.column ?? ''
  if (count > orphanLimit(entry, scope.rows)) orphanAbort(entry.table, column, count)
  if (action === 'fail' && count > 0) orphanAbort(entry.table, column, count)
  return action === 'fail' ? 'none' : action
}

async function insertUnlisted(conn: SqlConn, pairs: Map<string, string>): Promise<void> {
  const rows = [...pairs]
  if (rows.length === 0) return
  const marks = rows.map(() => '(?, ?, ?)').join(', ')
  const params: string[] = []
  for (const [oldId, newId] of rows) params.push('audit_unlisted', oldId, newId)
  await conn.query(
    'INSERT INTO `_sanitize_idmap` (`table_name`, `old_id`, `new_id`) VALUES ' +
      marks +
      ' ON DUPLICATE KEY UPDATE `new_id` = VALUES(`new_id`)',
    params,
  )
}

async function writeMapped(
  conn: SqlConn,
  table: string,
  column: string,
  writes: ReadonlyArray<{ id: string; next: string }>,
): Promise<void> {
  const sql = `UPDATE ${quoteIdent(table)} SET ${quoteIdent(column)} = ? WHERE \`id\` = ?`
  for (const write of writes) await conn.query(sql, [write.next, write.id])
}

async function writeOrphans(
  conn: SqlConn,
  entry: MapEntry,
  ids: readonly string[],
  action: 'clear' | 'delete_row' | 'none',
  schema?: LiveSchema,
): Promise<OrphanTally | undefined> {
  const column = entry.column ?? ''
  if (ids.length === 0 || action === 'none') return undefined
  if (schema !== undefined) {
    rejectClear(
      { entry, domain: entry.remap_domain ?? entry.table, sentinel: false },
      schema,
      action,
    )
  }
  const sql =
    action === 'clear'
      ? `UPDATE ${quoteIdent(entry.table)} SET ${quoteIdent(column)} = NULL WHERE \`id\` = ?`
      : `DELETE FROM ${quoteIdent(entry.table)} WHERE \`id\` = ?`
  for (const id of ids) await conn.query(sql, [id])
  logInfo(`orphan foreign key ${entry.table}.${column}`, { count: ids.length })
  return {
    table: entry.table,
    column,
    cleared: action === 'clear' ? ids.length : 0,
    deleted: action === 'delete_row' ? ids.length : 0,
  }
}

async function remapHostColumn(
  conn: SqlConn,
  entry: MapEntry,
  cache: Map<string, Map<string, string>>,
  scope: PolyScope,
  schema?: LiveSchema,
): Promise<OrphanTally | undefined> {
  const column = entry.column
  if (column === undefined || entry.remap_domain === undefined) return undefined
  const rows = await queryRows(
    conn,
    `SELECT \`id\` AS id, \`host_type\` AS host_type, ${quoteIdent(column)} AS host_id FROM ${quoteIdent(entry.table)}`,
  )
  const writes: Array<{ id: string; next: string }> = []
  const orphans: string[] = []
  for (const row of rows) {
    if (row.host_id === null) continue
    const domain = hostDomain(entry.remap_domain, Number(textOf(row.host_type)))
    let ids = cache.get(domain)
    if (ids === undefined) {
      ids = await loadIds(conn, domain)
      cache.set(domain, ids)
    }
    const next = ids.get(idText(row.host_id))
    if (next === undefined) {
      if (missingDomain(scope, domain, ids.size)) emptyMapAbort(entry.table, column)
      orphans.push(idText(row.id))
      continue
    }
    writes.push({ id: idText(row.id), next })
  }
  const action = orphanDecision(entry, scope, orphans.length, false)
  await writeMapped(conn, entry.table, column, writes)
  return writeOrphans(conn, entry, orphans, action, schema)
}

function unlistedIds(rows: ReadonlyArray<Record<string, unknown>>, rules: ResourceRules): string[] {
  const ids: string[] = []
  for (const row of rows) {
    const type = textOf(row.resource_type)
    if (rowKind(row, rules) !== 'map') continue
    if (auditDomain(type) === 'audit_unlisted') ids.push(idText(row.resource_id))
  }
  return ids
}

interface SplitRows {
  cleared: string[]
  lookups: Array<Record<string, unknown>>
  pending: Array<Record<string, unknown>>
}

function splitResourceRows(
  rows: ReadonlyArray<Record<string, unknown>>,
  rules: ResourceRules,
): SplitRows {
  const cleared: string[] = []
  const lookups: Array<Record<string, unknown>> = []
  const pending: Array<Record<string, unknown>> = []
  for (const row of rows) {
    const kind = rowKind(row, rules)
    if (kind === 'keep') continue
    if (kind === 'clear') cleared.push(idText(row.id))
    else if (kind === 'lookup') lookups.push(row)
    else pending.push(row)
  }
  return { cleared, lookups, pending }
}

async function lookupNext(
  conn: SqlConn,
  cache: Map<string, Map<string, string>>,
  unlistedMap: Map<string, string>,
  rules: ResourceRules,
  row: Record<string, unknown>,
): Promise<string | undefined> {
  const rule = lookupRule(textOf(row.resource_type), actionOf(row), rules)
  if (rule === undefined || rule.lookup === undefined) return undefined
  const oldId = idText(row.resource_id)
  const hit = await mappedResource(conn, cache, unlistedMap, rule.lookup, oldId)
  if (hit !== undefined || rule.else_lookup === undefined) return hit
  return mappedResource(conn, cache, unlistedMap, rule.else_lookup, oldId)
}

async function resolveLookups(
  conn: SqlConn,
  cache: Map<string, Map<string, string>>,
  unlistedMap: Map<string, string>,
  rules: ResourceRules,
  rows: ReadonlyArray<Record<string, unknown>>,
): Promise<{ writes: Array<{ id: string; next: string }>; orphans: string[] }> {
  const writes: Array<{ id: string; next: string }> = []
  const orphans: string[] = []
  for (const row of rows) {
    const next = await lookupNext(conn, cache, unlistedMap, rules, row)
    if (next === undefined) orphans.push(idText(row.id))
    else writes.push({ id: idText(row.id), next })
  }
  return { writes, orphans }
}

async function resolveResourceRows(
  conn: SqlConn,
  entry: MapEntry,
  cache: Map<string, Map<string, string>>,
  unlistedMap: Map<string, string>,
  scope: PolyScope,
  pending: ReadonlyArray<Record<string, unknown>>,
): Promise<{ writes: Array<{ id: string; next: string }>; orphans: string[] }> {
  const column = entry.column ?? ''
  const writes: Array<{ id: string; next: string }> = []
  const orphans: string[] = []
  for (const row of pending) {
    const domain = auditDomain(textOf(row.resource_type))
    const next = await mappedResource(conn, cache, unlistedMap, domain, idText(row.resource_id))
    if (next === undefined) {
      const loaded = cache.get(domain)?.size ?? 0
      if (missingDomain(scope, domain, loaded)) emptyMapAbort(entry.table, column)
      orphans.push(idText(row.id))
      continue
    }
    writes.push({ id: idText(row.id), next })
  }
  return { writes, orphans }
}

async function remapResourceColumn(
  conn: SqlConn,
  entry: MapEntry,
  pepper: string,
  cache: Map<string, Map<string, string>>,
  scope: PolyScope,
  hasForeignKey: boolean,
  rules: ResourceRules,
  schema?: LiveSchema,
): Promise<OrphanTally[]> {
  const column = entry.column
  if (column === undefined) return []
  const rows = await queryRows(
    conn,
    `SELECT \`id\` AS id, \`action\` AS action, \`resource_type\` AS resource_type, ${quoteIdent(column)} AS resource_id
      FROM ${quoteIdent(entry.table)} WHERE ${quoteIdent(column)} IS NOT NULL`,
  )
  const unlistedMap = permutationOf(pepper, 'audit_unlisted', [
    ...new Set(unlistedIds(rows, rules)),
  ])
  await insertUnlisted(conn, unlistedMap)
  const planned = splitResourceRows(rows, rules)
  const looked = await resolveLookups(conn, cache, unlistedMap, rules, planned.lookups)
  const resolved = await resolveResourceRows(
    conn,
    entry,
    cache,
    unlistedMap,
    scope,
    planned.pending,
  )
  const orphans = looked.orphans.concat(resolved.orphans)
  const action = orphanDecision(entry, scope, orphans.length, hasForeignKey)
  await writeMapped(conn, entry.table, column, looked.writes.concat(resolved.writes))
  const tallies: OrphanTally[] = []
  const cleared = await writeOrphans(conn, entry, planned.cleared, 'clear', schema)
  const dangling = await writeOrphans(conn, entry, orphans, action, schema)
  if (cleared !== undefined) tallies.push(cleared)
  if (dangling !== undefined) tallies.push(dangling)
  return tallies
}

async function rowCount(conn: SqlConn, table: string): Promise<number> {
  const rows = await queryRows(conn, `SELECT COUNT(*) AS row_count FROM ${quoteIdent(table)}`)
  const value = rows[0]?.row_count
  return typeof value === 'number' ? value : Number(value ?? 0)
}

export async function applyPolymorphic(
  conn: SqlConn,
  entries: readonly MapEntry[],
  pepper: string,
  runId: string,
  source: PackSource = 'prod-clone',
  schema?: LiveSchema,
  auditRules: readonly AuditResourceRule[] = [],
): Promise<OrphanTally[]> {
  await assertWatermark(conn, runId)
  logInfo('polymorphic remap')
  await ensureIdMap(conn)
  const cache = new Map<string, Map<string, string>>()
  const permuted = new Set(schema === undefined ? [] : permutationTables(schema, entries))
  const live = new Set(schema === undefined ? [] : liveTables(schema))
  const rules = resourceRules(entries, auditRules)
  const tallies: OrphanTally[] = []
  for (const entry of entries) {
    if (entry.column === undefined || entry.remap_format !== 'host_id') continue
    const scope = { source, live, permuted, rows: await rowCount(conn, entry.table) }
    const tally = await remapHostColumn(conn, entry, cache, scope, schema)
    if (tally !== undefined) tallies.push(tally)
  }
  for (const entry of entries) {
    if (entry.column === undefined || entry.remap_format !== 'resource_id') continue
    const scope = { source, live, permuted, rows: await rowCount(conn, entry.table) }
    const hasForeignKey =
      schema !== undefined && foreignKeyFor(schema, entry.table, entry.column) !== undefined
    const found = await remapResourceColumn(
      conn,
      entry,
      pepper,
      cache,
      scope,
      hasForeignKey,
      rules,
      schema,
    )
    tallies.push(...found)
  }
  return tallies
}
