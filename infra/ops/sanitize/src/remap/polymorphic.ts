import { requireClassB } from '../badValues/classB.js'
import type { AuditResourceRule, MapEntry } from '../map/mapSchema.js'
import type { PackSource } from '../pack/packDump.js'
import { logInfo } from '../log.js'
import {
  foreignKeyFor,
  liveTables,
  queryRows,
  quoteIdent,
  textOf,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import { assertWatermark } from '../sql/watermark.js'
import { ensureIdMap, permutationTables } from './assignSurrogates.js'
import { emptyMapAbort, type OrphanTally } from './orphanPolicy.js'
import { DOCUMENT_HOST_CODEBOOK, EXTERNAL_CREDENTIAL_HOST_CODEBOOK } from './codebooks.js'
import {
  checkOrphanWrite,
  missingDomain,
  orphanDecision,
  orphanTally,
  type PolyScope,
} from './polymorphicShared.js'
import { resourceRules } from './polymorphicResource.js'
import { remapResourceColumn } from './polymorphicSql.js'

export { auditDomain } from './polymorphicShared.js'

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

const BOOKS: Record<string, Readonly<Record<number, string>>> = {
  document_host: DOCUMENT_HOST_CODEBOOK,
  external_credential_host: EXTERNAL_CREDENTIAL_HOST_CODEBOOK,
}

/** The host_type code to domain table as a CASE. Codes and domains are fixed, so they are inlined. */
function hostDomainSql(remapDomain: string): { sql: string; codes: string } {
  const book = BOOKS[remapDomain]
  if (book === undefined) hostDomain(remapDomain, 0)
  const pairs = Object.entries(book ?? {})
  const whens = pairs.map(([code, domain]) => `WHEN ${Number(code)} THEN '${domain}'`).join(' ')
  return {
    sql: `CASE c.\`host_type\` ${whens} END`,
    codes: pairs.map(([code]) => String(Number(code))).join(', '),
  }
}

async function count(conn: SqlConn, sql: string, params: unknown[] = []): Promise<number> {
  const rows = await queryRows(conn, sql, params)
  return Number(rows[0]?.orphan_count ?? 0)
}

/** A host_type outside the codebook stops the run, with the same error `hostDomain` gives. */
async function rejectUnknownHostType(conn: SqlConn, entry: MapEntry, codes: string): Promise<void> {
  const rows = await queryRows(
    conn,
    `SELECT \`host_type\` AS host_type FROM ${quoteIdent(entry.table)}
      WHERE \`host_id\` IS NOT NULL AND \`host_type\` NOT IN (${codes}) ORDER BY \`id\` LIMIT 1`,
  )
  if (rows[0] !== undefined)
    hostDomain(entry.remap_domain as string, Number(textOf(rows[0].host_type)))
}

/** Stops when a host domain has no id map at all but a row needs it. */
async function checkMissingHostMaps(
  conn: SqlConn,
  entry: MapEntry,
  scope: PolyScope,
  from: string,
  domainSql: string,
  columnSql: string,
): Promise<void> {
  const missing = await queryRows(
    conn,
    `SELECT ${domainSql} AS domain, COUNT(*) AS orphan_count ${from} WHERE c.${columnSql} IS NOT NULL AND m.old_id IS NULL GROUP BY ${domainSql}`,
  )
  for (const row of missing) {
    const domain = String(row.domain)
    const loaded = await count(
      conn,
      'SELECT COUNT(*) AS orphan_count FROM `_sanitize_idmap` WHERE `table_name` = ?',
      [domain],
    )
    if (missingDomain(scope, domain, loaded)) emptyMapAbort(entry.table, entry.column as string)
  }
}

async function remapHostColumn(
  conn: SqlConn,
  entry: MapEntry,
  scope: PolyScope,
  schema?: LiveSchema,
): Promise<OrphanTally | undefined> {
  const column = entry.column
  if (column === undefined || entry.remap_domain === undefined) return undefined
  const table = quoteIdent(entry.table)
  const columnSql = quoteIdent(column)
  const domain = hostDomainSql(entry.remap_domain)
  await rejectUnknownHostType(conn, entry, domain.codes)
  const from = `FROM ${table} AS c LEFT JOIN \`_sanitize_idmap\` AS m ON m.table_name = ${domain.sql} AND m.old_id = c.${columnSql}`
  await checkMissingHostMaps(conn, entry, scope, from, domain.sql, columnSql)
  const orphans = await count(
    conn,
    `SELECT COUNT(*) AS orphan_count ${from} WHERE c.${columnSql} IS NOT NULL AND m.old_id IS NULL`,
  )
  const action = orphanDecision(entry, scope, orphans, false)
  checkOrphanWrite(entry, orphans, action, schema)
  const joins = `${table} AS c LEFT JOIN \`_sanitize_idmap\` AS m ON m.table_name = ${domain.sql} AND m.old_id = c.${columnSql}`
  if (orphans > 0 && action === 'clear') {
    await conn.query(
      `UPDATE ${joins} SET c.${columnSql} = NULL WHERE c.${columnSql} IS NOT NULL AND m.old_id IS NULL`,
    )
  } else if (orphans > 0 && action === 'delete_row') {
    await conn.query(`DELETE c FROM ${joins} WHERE c.${columnSql} IS NOT NULL AND m.old_id IS NULL`)
  }
  await conn.query(`UPDATE ${joins} SET c.${columnSql} = m.new_id WHERE m.old_id IS NOT NULL`)
  return orphanTally(entry, orphans, action)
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
  const permuted = new Set(schema === undefined ? [] : permutationTables(schema, entries))
  const live = new Set(schema === undefined ? [] : liveTables(schema))
  const rules = resourceRules(entries, auditRules)
  const tallies: OrphanTally[] = []
  for (const entry of entries) {
    if (entry.column === undefined || entry.remap_format !== 'host_id') continue
    const scope = { source, live, permuted, rows: await rowCount(conn, entry.table) }
    const tally = await remapHostColumn(conn, entry, scope, schema)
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
      scope,
      hasForeignKey,
      rules,
      schema,
    )
    tallies.push(...found)
  }
  return tallies
}
