import { hmacHex } from '../hmac.js'
import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import {
  columnOn,
  idText,
  isSingleIdPrimaryKey,
  queryRows,
  quoteIdent,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import { assertWatermark } from '../sql/watermark.js'

const BATCH = 5000

const SIGNED: Record<string, bigint> = {
  tinyint: 127n,
  smallint: 32767n,
  mediumint: 8388607n,
  int: 2147483647n,
  bigint: 9223372036854775807n,
}

const UNSIGNED: Record<string, bigint> = {
  tinyint: 255n,
  smallint: 65535n,
  mediumint: 16777215n,
  int: 4294967295n,
  bigint: 18446744073709551615n,
}

export const IDMAP_SQL = `CREATE TABLE IF NOT EXISTS \`_sanitize_idmap\` (
  \`table_name\` VARCHAR(64) NOT NULL,
  \`old_id\` BIGINT NOT NULL,
  \`new_id\` BIGINT NOT NULL,
  PRIMARY KEY (\`table_name\`, \`old_id\`),
  KEY \`idx_sanitize_idmap_new\` (\`table_name\`, \`new_id\`)
)`

export interface IdPair {
  oldId: string
  newId: string
}

export interface IdPlan {
  table: string
  offset: string
  pairs: IdPair[]
}

export function integerLimit(columnType: string): bigint {
  const unsigned = columnType.includes('unsigned')
  const base = columnType.split(/[\s(]/)[0] ?? ''
  const limit = (unsigned ? UNSIGNED : SIGNED)[base]
  if (limit === undefined) throw new Error(`unsupported id type ${columnType}`)
  return limit
}

export function offsetOverflows(maxOld: bigint, columnType: string): boolean {
  return maxOld * 2n > integerLimit(columnType)
}

export function compareRank(
  left: { key: string; id: string },
  right: { key: string; id: string },
): number {
  if (left.key < right.key) return -1
  if (left.key > right.key) return 1
  if (left.id < right.id) return -1
  if (left.id > right.id) return 1
  return 0
}

export function permutationOf(
  pepper: string,
  table: string,
  oldIds: readonly string[],
): Map<string, string> {
  const ranked = oldIds.map((id) => ({ id, key: hmacHex(pepper, [table, id]) }))
  ranked.sort(compareRank)
  const mapped = new Map<string, string>()
  ranked.forEach((row, index) => mapped.set(row.id, String(index + 1)))
  return mapped
}

export function permutationTables(schema: LiveSchema, entries: readonly MapEntry[]): string[] {
  const tables: string[] = []
  for (const entry of entries) {
    if (entry.column !== 'id' || entry.remap_format !== 'surrogate_int') continue
    if (!isSingleIdPrimaryKey(schema, entry.table)) continue
    if (!tables.includes(entry.table)) tables.push(entry.table)
  }
  return tables
}

export function planIds(
  pepper: string,
  table: string,
  oldIds: readonly string[],
  columnType: string,
): IdPlan {
  if (oldIds.length === 0) return { table, offset: '0', pairs: [] }
  for (const id of oldIds) {
    if (BigInt(id) <= 0n) throw new Error(`non-positive id on ${table}`)
  }
  let max = 0n
  for (const id of oldIds) {
    const value = BigInt(id)
    if (value > max) max = value
  }
  if (offsetOverflows(max, columnType)) throw new Error(`surrogate offset overflows ${table}`)
  const pairs = [...permutationOf(pepper, table, oldIds)].map(([oldId, newId]) => ({
    oldId,
    newId,
  }))
  return { table, offset: max.toString(), pairs }
}

async function readIds(conn: SqlConn, table: string): Promise<string[]> {
  const rows = await queryRows(conn, `SELECT \`id\` AS id FROM ${quoteIdent(table)}`)
  return rows.map((row) => idText(row.id))
}

function idColumnType(schema: LiveSchema, table: string): string {
  const column = columnOn(schema, table, 'id')
  if (column === undefined) throw new Error(`id column absent ${table}`)
  return column.columnType
}

export async function ensureIdMap(conn: SqlConn): Promise<void> {
  await conn.query(IDMAP_SQL)
}

async function insertPairs(conn: SqlConn, table: string, pairs: readonly IdPair[]): Promise<void> {
  for (let start = 0; start < pairs.length; start += BATCH) {
    const slice = pairs.slice(start, start + BATCH)
    const marks = slice.map(() => '(?, ?, ?)').join(', ')
    const params: string[] = []
    for (const pair of slice) params.push(table, pair.oldId, pair.newId)
    await conn.query(
      `INSERT INTO \`_sanitize_idmap\` (\`table_name\`, \`old_id\`, \`new_id\`) VALUES ${marks}`,
      params,
    )
  }
}

async function writePlanRows(conn: SqlConn, plan: IdPlan): Promise<void> {
  if (plan.pairs.length === 0) return
  const table = quoteIdent(plan.table)
  await insertPairs(conn, plan.table, plan.pairs)
  await conn.query(`UPDATE ${table} SET \`id\` = \`id\` + ?`, [plan.offset])
  await conn.query(
    `UPDATE ${table} AS t JOIN \`_sanitize_idmap\` AS m
      ON m.table_name = ? AND m.old_id = t.\`id\` - ?
      SET t.\`id\` = m.new_id`,
    [plan.table, plan.offset],
  )
}

async function setAutoIncrement(conn: SqlConn, plan: IdPlan): Promise<void> {
  await conn.query(`ALTER TABLE ${quoteIdent(plan.table)} AUTO_INCREMENT = ?`, [
    plan.pairs.length + 1,
  ])
}

async function commitPlans(conn: SqlConn, plans: readonly IdPlan[]): Promise<void> {
  await conn.query('START TRANSACTION')
  try {
    for (const plan of plans) await writePlanRows(conn, plan)
    await conn.query('COMMIT')
  } catch (error) {
    await conn.query('ROLLBACK')
    throw error
  }
}

export async function assignSurrogates(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  pepper: string,
  runId: string,
): Promise<void> {
  await assertWatermark(conn, runId)
  const plans: IdPlan[] = []
  for (const table of permutationTables(schema, entries)) {
    plans.push(planIds(pepper, table, await readIds(conn, table), idColumnType(schema, table)))
  }
  logInfo('assign surrogates', { tables: plans.length })
  await ensureIdMap(conn)
  await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  try {
    await commitPlans(conn, plans)
    for (const plan of plans) await setAutoIncrement(conn, plan)
  } finally {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1')
  }
}
