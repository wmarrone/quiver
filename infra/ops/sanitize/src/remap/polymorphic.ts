import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import {
  idText,
  queryRows,
  quoteIdent,
  textOf,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import { assertWatermark } from '../sql/watermark.js'
import { ensureIdMap, permutationOf } from './assignSurrogates.js'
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
  if (domain === undefined) throw new Error(`unknown host_type ${code} on ${remapDomain}`)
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

function requireMapped(ids: Map<string, string>, oldId: string, label: string): string {
  const next = ids.get(oldId)
  if (next === undefined) throw new Error(`dangling id ${label}`)
  return next
}

async function mappedResource(
  conn: SqlConn,
  cache: Map<string, Map<string, string>>,
  unlistedMap: Map<string, string>,
  domain: string,
  oldId: string,
  label: string,
): Promise<string> {
  if (domain === 'audit_unlisted') {
    const next = unlistedMap.get(oldId)
    if (next === undefined) throw new Error(`dangling id ${label}`)
    return next
  }
  let ids = cache.get(domain)
  if (ids === undefined) {
    ids = await loadIds(conn, domain)
    cache.set(domain, ids)
  }
  return requireMapped(ids, oldId, label)
}

async function remapHostColumn(
  conn: SqlConn,
  entry: MapEntry,
  cache: Map<string, Map<string, string>>,
): Promise<void> {
  const column = entry.column
  if (column === undefined || entry.remap_domain === undefined) return
  const table = quoteIdent(entry.table)
  const rows = await queryRows(
    conn,
    `SELECT \`id\` AS id, \`host_type\` AS host_type, ${quoteIdent(column)} AS host_id FROM ${table}`,
  )
  for (const row of rows) {
    if (row.host_id === null) continue
    const domain = hostDomain(entry.remap_domain, Number(textOf(row.host_type)))
    let ids = cache.get(domain)
    if (ids === undefined) {
      ids = await loadIds(conn, domain)
      cache.set(domain, ids)
    }
    const next = requireMapped(ids, idText(row.host_id), `${entry.table}.${column}`)
    await conn.query(`UPDATE ${table} SET ${quoteIdent(column)} = ? WHERE \`id\` = ?`, [
      next,
      idText(row.id),
    ])
  }
}

async function insertUnlisted(conn: SqlConn, pairs: Map<string, string>): Promise<void> {
  const rows = [...pairs]
  if (rows.length === 0) return
  const marks = rows.map(() => '(?, ?, ?)').join(', ')
  const params: string[] = []
  for (const [oldId, newId] of rows) params.push('audit_unlisted', oldId, newId)
  await conn.query(
    'INSERT INTO `_sanitize_idmap` (`table_name`, `old_id`, `new_id`) VALUES ' + marks,
    params,
  )
}

async function remapResourceColumn(
  conn: SqlConn,
  entry: MapEntry,
  pepper: string,
  cache: Map<string, Map<string, string>>,
): Promise<void> {
  const column = entry.column
  if (column === undefined) return
  const table = quoteIdent(entry.table)
  const rows = await queryRows(
    conn,
    `SELECT \`id\` AS id, \`resource_type\` AS resource_type, ${quoteIdent(column)} AS resource_id
      FROM ${table} WHERE ${quoteIdent(column)} IS NOT NULL`,
  )
  const unlisted: string[] = []
  for (const row of rows) {
    if (auditDomain(textOf(row.resource_type)) === 'audit_unlisted')
      unlisted.push(idText(row.resource_id))
  }
  const unlistedMap = permutationOf(pepper, 'audit_unlisted', [...new Set(unlisted)])
  await insertUnlisted(conn, unlistedMap)
  for (const row of rows) {
    const resourceType = textOf(row.resource_type)
    const oldId = idText(row.resource_id)
    const domain = auditDomain(resourceType)
    const label = `${entry.table}.${column}`
    const next = await mappedResource(conn, cache, unlistedMap, domain, oldId, label)
    await conn.query(`UPDATE ${table} SET ${quoteIdent(column)} = ? WHERE \`id\` = ?`, [
      next,
      idText(row.id),
    ])
  }
}

export async function applyPolymorphic(
  conn: SqlConn,
  entries: readonly MapEntry[],
  pepper: string,
  runId: string,
): Promise<void> {
  await assertWatermark(conn, runId)
  logInfo('polymorphic remap')
  await ensureIdMap(conn)
  const cache = new Map<string, Map<string, string>>()
  for (const entry of entries) {
    if (entry.column === undefined || entry.remap_format !== 'host_id') continue
    await remapHostColumn(conn, entry, cache)
  }
  for (const entry of entries) {
    if (entry.column === undefined || entry.remap_format !== 'resource_id') continue
    await remapResourceColumn(conn, entry, pepper, cache)
  }
}
