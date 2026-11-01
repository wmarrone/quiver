import { createHash } from 'node:crypto'
import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import {
  columnOn,
  inUniqueIndex,
  quoteIdent,
  queryRows,
  idText,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import { WRITE_PAGE } from './batchUpdate.js'
import { assertWatermark } from './watermark.js'

const TEXT_TYPES = new Set(['char', 'varchar', 'text', 'tinytext', 'mediumtext', 'longtext'])

export function tokenHashDigest(pepper: string, id: string): string {
  return createHash('sha256')
    .update(pepper, 'utf8')
    .update('\u0000', 'utf8')
    .update('workflow_access_grant.token_hash', 'utf8')
    .update('\u0000', 'utf8')
    .update(id, 'utf8')
    .digest('hex')
}

export type SecretWrite = 'null' | 'json' | 'empty' | 'token_hash'

export function secretWriteKind(schema: LiveSchema, entry: MapEntry): SecretWrite {
  if (entry.column === undefined) throw new Error(`secrets_null path ${entry.table}`)
  if (entry.table === 'workflow_access_grant' && entry.column === 'token_hash') return 'token_hash'
  const live = columnOn(schema, entry.table, entry.column)
  if (live === undefined)
    throw new Error(`secrets_null column absent ${entry.table}.${entry.column}`)
  if (live.nullable) return 'null'
  if (live.dataType === 'json') return 'json'
  const unique = inUniqueIndex(schema, entry.table, entry.column)
  if (TEXT_TYPES.has(live.dataType) && !unique) return 'empty'
  throw new Error(`secrets_null has no empty value ${entry.table}.${entry.column}`)
}

function columnEntries(entries: MapEntry[]): MapEntry[] {
  return entries.filter((entry) => entry.action === 'secrets_null' && entry.column !== undefined)
}

async function writeLiteral(
  conn: SqlConn,
  table: string,
  column: string,
  value: string | null,
): Promise<void> {
  const sql = `UPDATE ${quoteIdent(table)} SET ${quoteIdent(column)} = ?`
  await conn.query(sql, [value])
}

async function writeTokenHashPage(
  conn: SqlConn,
  rows: readonly { id: string; value: string }[],
  asOf: Date,
): Promise<void> {
  for (let offset = 0; offset < rows.length; offset += WRITE_PAGE) {
    const page = rows.slice(offset, offset + WRITE_PAGE)
    const when = page.map(() => 'WHEN ? THEN ?').join(' ')
    const params: unknown[] = []
    for (const row of page) params.push(row.id, row.value)
    params.push(asOf)
    for (const row of page) params.push(row.id)
    const ids = page.map(() => '?').join(', ')
    await conn.query(
      `UPDATE \`workflow_access_grant\` SET \`token_hash\` = CASE \`id\` ${when} END, \`revoked_at\` = IF(\`revoked_at\` IS NULL, ?, \`revoked_at\`) WHERE \`id\` IN (${ids})`,
      params,
    )
  }
}

async function writeTokenHashes(conn: SqlConn, pepper: string, asOf: Date): Promise<void> {
  let after = ''
  for (;;) {
    const rows = await queryRows(
      conn,
      'SELECT `id` AS id, `token_hash` AS token_hash, `revoked_at` AS revoked_at FROM `workflow_access_grant` WHERE `id` > ? ORDER BY `id` LIMIT 5000',
      [after],
    )
    if (rows.length === 0) return
    const changed: { id: string; value: string }[] = []
    for (const row of rows) {
      const id = idText(row.id)
      const next = tokenHashDigest(pepper, id)
      if (next === textOf(row.token_hash) && row.revoked_at != null) continue
      changed.push({ id, value: next })
    }
    await writeTokenHashPage(conn, changed, asOf)
    after = idText(rows[rows.length - 1]?.id)
    if (rows.length < 5000) return
  }
}

function textOf(value: unknown): string | null {
  if (value == null) return null
  return String(value)
}

export async function applySecretsNull(
  conn: SqlConn,
  schema: LiveSchema,
  entries: MapEntry[],
  pepper: string,
  asOf: Date,
  runId: string,
): Promise<void> {
  await assertWatermark(conn, runId)
  logInfo('secrets null')
  for (const entry of columnEntries(entries)) {
    const column = entry.column
    if (column === undefined) continue
    const kind = secretWriteKind(schema, entry)
    if (kind === 'token_hash') {
      await writeTokenHashes(conn, pepper, asOf)
      continue
    }
    if (kind === 'null') await writeLiteral(conn, entry.table, column, null)
    else if (kind === 'json') await writeLiteral(conn, entry.table, column, '{}')
    else await writeLiteral(conn, entry.table, column, '')
  }
}
