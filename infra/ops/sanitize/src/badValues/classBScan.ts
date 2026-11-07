import { requireClassB } from './classB.js'
import type { MapEntry } from '../map/mapSchema.js'
import { orphanAbort } from '../remap/orphanPolicy.js'
import { hostDomain } from '../remap/polymorphic.js'
import {
  quoteIdent,
  type LiveForeignKey,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'

const HOST_DOMAINS = new Set(['document_host', 'external_credential_host'])

function countOf(rows: unknown[], field: string): number {
  const first = rows[0] as Record<string, unknown> | undefined
  const value = first?.[field]
  const parsed = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

async function query(conn: SqlConn, sql: string, params: unknown[] = []): Promise<unknown[]> {
  const [rows] = await conn.query(sql, params)
  return Array.isArray(rows) ? rows : []
}

function liveColumn(schema: LiveSchema, table: string, column: string): boolean {
  return schema.columns.some((item) => item.table === table && item.column === column)
}

async function scanHostTypes(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
): Promise<void> {
  const tables = new Map<string, string>()
  for (const entry of entries) {
    if (entry.remap_domain !== undefined && HOST_DOMAINS.has(entry.remap_domain)) {
      tables.set(entry.table, entry.remap_domain)
    }
  }
  for (const [table, domain] of tables) {
    if (!liveColumn(schema, table, 'host_type')) continue
    const rows = await query(
      conn,
      `SELECT \`host_type\` AS code, COUNT(*) AS n FROM ${quoteIdent(table)} GROUP BY \`host_type\``,
    )
    let bad = 0
    for (const row of rows) {
      const record = row as { code?: unknown; n?: unknown }
      const code = Number(record.code)
      try {
        if (Number.isInteger(code)) hostDomain(domain, code)
        else bad += countOf([row], 'n')
      } catch {
        bad += countOf([row], 'n')
      }
    }
    if (bad > 0) {
      requireClassB('host_type')
      throw new Error(`${table}.host_type count=${bad}`)
    }
  }
}

async function scanMinimumIds(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
): Promise<void> {
  const tables = new Set(
    entries.filter((entry) => entry.action === 'structural_remap').map((entry) => entry.table),
  )
  for (const table of tables) {
    if (!liveColumn(schema, table, 'id')) continue
    const rows = await query(
      conn,
      `SELECT COUNT(*) AS n FROM ${quoteIdent(table)} WHERE \`id\` IS NULL OR \`id\` <= 0`,
    )
    const bad = countOf(rows, 'n')
    if (bad > 0) {
      requireClassB('min_id')
      throw new Error(`${table}.id count=${bad}`)
    }
  }
}

function orphanLimit(rows: number): number {
  return Math.max(1000, rows * 0.005)
}

async function orphanCount(conn: SqlConn, key: LiveForeignKey): Promise<number> {
  const child = quoteIdent(key.table)
  const column = quoteIdent(key.column)
  const parent = quoteIdent(key.referencedTable)
  const parentColumn = quoteIdent(key.referencedColumn)
  const rows = await query(
    conn,
    `SELECT COUNT(*) AS n FROM ${child} AS c LEFT JOIN ${parent} AS p ON p.${parentColumn} = c.${column} WHERE c.${column} IS NOT NULL AND p.${parentColumn} IS NULL`,
  )
  return countOf(rows, 'n')
}

async function scanOrphans(conn: SqlConn, schema: LiveSchema): Promise<void> {
  for (const key of schema.foreignKeys) {
    if (!liveColumn(schema, key.table, key.column)) continue
    if (!liveColumn(schema, key.referencedTable, key.referencedColumn)) continue
    const present = await query(conn, `SELECT COUNT(*) AS n FROM ${quoteIdent(key.table)}`)
    const count = await orphanCount(conn, key)
    if (count > orphanLimit(countOf(present, 'n'))) orphanAbort(key.table, key.column, count)
  }
}

/** Class B reads that must finish before any write. A hit throws table.column and a count. */
export async function scanClassB(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
): Promise<void> {
  await scanHostTypes(conn, schema, entries)
  await scanMinimumIds(conn, schema, entries)
  await scanOrphans(conn, schema)
}
