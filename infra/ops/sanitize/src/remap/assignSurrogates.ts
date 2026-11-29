import { requireClassB } from '../badValues/classB.js'
import { hmacHex } from '../hmac.js'
import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import { recordTable, type RunProgress } from '../measure/progress.js'
import { logPhase } from '../measure/visibility.js'
import {
  columnOn,
  isSingleIdPrimaryKey,
  queryRows,
  quoteIdent,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import { prepareSession, runUnits, type PoolOpts } from '../parallel/pool.js'
import { sqlPage } from '../sql/pageSize.js'
import { assertWatermark } from '../sql/watermark.js'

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
  PRIMARY KEY (\`table_name\`, \`old_id\`)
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
  return rows.map((row) => {
    const id = String(row.id ?? '').trim()
    if (!/^[1-9]\d*$/.test(id)) {
      requireClassB('min_id')
      throw new Error(`minimum id ${table}.id count=1`)
    }
    return id
  })
}

function idColumnType(schema: LiveSchema, table: string): string {
  const column = columnOn(schema, table, 'id')
  if (column === undefined) throw new Error(`id column absent ${table}`)
  return column.columnType
}

export async function ensureIdMap(conn: SqlConn): Promise<void> {
  await conn.query(IDMAP_SQL)
}

async function insertPairs(
  conn: SqlConn,
  table: string,
  pairs: readonly IdPair[],
  pageSize: number,
): Promise<void> {
  for (let start = 0; start < pairs.length; start += pageSize) {
    const slice = pairs.slice(start, start + pageSize)
    const marks = slice.map(() => '(?, ?, ?)').join(', ')
    const params: string[] = []
    for (const pair of slice) params.push(table, pair.oldId, pair.newId)
    await conn.query(
      `INSERT INTO \`_sanitize_idmap\` (\`table_name\`, \`old_id\`, \`new_id\`) VALUES ${marks}`,
      params,
    )
  }
}

async function writePlanRows(conn: SqlConn, plan: IdPlan, pageSize: number): Promise<void> {
  if (plan.pairs.length === 0) return
  const table = quoteIdent(plan.table)
  await insertPairs(conn, plan.table, plan.pairs, pageSize)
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

async function commitPlan(
  conn: SqlConn,
  plan: IdPlan,
  pageSize: number,
  progress?: RunProgress,
): Promise<void> {
  const started = Date.now()
  await conn.query('START TRANSACTION')
  try {
    await writePlanRows(conn, plan, pageSize)
    await conn.query('COMMIT')
    const ms = Date.now() - started
    logPhase({ phase: 'assign', table: plan.table, rows: plan.pairs.length, ms })
    recordTable(progress, 'assign', plan.table, ms, plan.pairs.length)
  } catch (error) {
    await conn.query('ROLLBACK')
    throw error
  }
}

/**
 * Each table is one unit: its id map rows and its primary-key rewrite touch only that table, so
 * workers never share a table. The checks that read every table run after all workers settle.
 */
async function commitPlans(
  conn: SqlConn,
  plans: readonly IdPlan[],
  settings: { pageSize: number; runId: string; progress?: RunProgress; pool?: PoolOpts },
): Promise<void> {
  const units = plans.map((plan) => ({ name: plan.table, weight: plan.pairs.length, item: plan }))
  await runUnits(conn, units, settings.pool, {
    phase: 'assign',
    prepare: (worker) =>
      prepareSession(worker, { foreignKeys: false, uniqueChecks: false, runId: settings.runId }),
    run: (target, unit) => commitPlan(target, unit.item, settings.pageSize, settings.progress),
  })
}

async function assertUniqueIndexes(conn: SqlConn, schema: LiveSchema): Promise<void> {
  const grouped = new Map<string, { table: string; name: string; columns: string[] }>()
  for (const index of schema.indexes) {
    if (index.nonUnique) continue
    const key = `${index.table}\u0000${index.indexName}`
    const row = grouped.get(key) ?? { table: index.table, name: index.indexName, columns: [] }
    row.columns[index.seq] = index.column
    grouped.set(key, row)
  }
  for (const index of grouped.values()) {
    const columns = index.columns
      .filter((column) => column.length > 0)
      .map((column) => quoteIdent(column))
    if (columns.length === 0) continue
    const list = columns.join(', ')
    // MySQL unique indexes treat NULL as distinct, so two all-null claims are not a collision.
    const present = columns.map((column) => `${column} IS NOT NULL`).join(' AND ')
    const rows = await queryRows(
      conn,
      `SELECT ${list} FROM ${quoteIdent(index.table)} WHERE ${present} GROUP BY ${list} HAVING COUNT(*) > 1 LIMIT 1`,
    )
    if (rows.length > 0) throw new Error(`duplicate unique ${index.table}.${index.name}`)
  }
}

async function assertNoDuplicateSurrogates(conn: SqlConn): Promise<void> {
  const rows = await queryRows(
    conn,
    `SELECT table_name FROM \`_sanitize_idmap\` GROUP BY table_name, new_id HAVING COUNT(*) > 1 LIMIT 1`,
  )
  if (rows.length > 0) throw new Error('duplicate surrogate id')
}

export async function assignSurrogates(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  pepper: string,
  runId: string,
  pageSize?: number,
  progress?: RunProgress,
  pool?: PoolOpts,
): Promise<void> {
  const limit = sqlPage(pageSize)
  await assertWatermark(conn, runId)
  const plans: IdPlan[] = []
  for (const table of permutationTables(schema, entries)) {
    plans.push(planIds(pepper, table, await readIds(conn, table), idColumnType(schema, table)))
  }
  logInfo('assign surrogates', { tables: plans.length })
  await ensureIdMap(conn)
  await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  await conn.query('SET unique_checks = 0')
  try {
    await commitPlans(conn, plans, { pageSize: limit, runId, progress, pool })
    await assertUniqueIndexes(conn, schema)
    await assertNoDuplicateSurrogates(conn)
    for (const plan of plans) await setAutoIncrement(conn, plan)
  } finally {
    await conn.query('SET unique_checks = 1')
    await conn.query('SET FOREIGN_KEY_CHECKS = 1')
  }
}
