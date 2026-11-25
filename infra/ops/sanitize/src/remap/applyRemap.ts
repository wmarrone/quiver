import type { MapEntry } from '../map/mapSchema.js'
import type { PackSource } from '../pack/packDump.js'
import { logInfo } from '../log.js'
import { recordTable, type RunProgress } from '../measure/progress.js'
import { logPhase } from '../measure/visibility.js'
import { permutationTables } from './assignSurrogates.js'
import { enforceOrphans, type OrphanColumn, type OrphanTally } from './orphanPolicy.js'
import {
  columnOn,
  foreignKeyFor,
  inUniqueIndex,
  isGeneratedExtra,
  isSingleIdPrimaryKey,
  queryRows,
  quoteIdent,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import { colocate, prepareSession, runUnits, weighUnits, type PoolOpts } from '../parallel/pool.js'
import { inTransaction } from '../sql/paging.js'
import { assertWatermark } from '../sql/watermark.js'

export interface RemapStatement {
  sql: string
  params: unknown[]
  kind?: 'offset' | 'add' | 'place'
  label?: string
  /** One dangling count per column, in map order. Set when several columns share a query. */
  countLabels?: string[]
  /** On a dangling count: the tables it reads for ids only. */
  parents?: string[]
  /** On a single-column dangling count: what the query checks, so a table's checks can share one. */
  check?: DanglingCheck
}

interface DanglingCheck {
  column: string
  domain: string
  sentinel: boolean
}

function domainFor(schema: LiveSchema, entry: MapEntry): string {
  const column = entry.column ?? ''
  if (entry.remap_format === 'sentinel_location') return 'location'
  if (entry.remap_domain !== undefined) return entry.remap_domain
  const foreign = foreignKeyFor(schema, entry.table, column)
  if (foreign === undefined) {
    throw new Error(`surrogate_int missing remap_domain ${entry.table}.${column}`)
  }
  return foreign.referencedTable
}

function danglingSelect(
  table: string,
  column: string,
  domain: string,
  sentinel: boolean,
): RemapStatement {
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  const parentSql = quoteIdent(domain)
  const dangling = sentinel
    ? `c.${columnSql} IS NOT NULL AND c.${columnSql} NOT IN (-1, 0) AND p.\`id\` IS NULL`
    : `c.${columnSql} IS NOT NULL AND p.\`id\` IS NULL`
  return {
    sql: `SELECT COUNT(*) AS c FROM ${tableSql} AS c LEFT JOIN ${parentSql} AS p ON p.\`id\` = c.${columnSql} WHERE ${dangling}`,
    params: [],
    label: `${table}.${column}`,
    parents: [domain],
    check: { column, domain, sentinel },
  }
}

function directUpdate(
  table: string,
  column: string,
  domain: string,
  sentinel: boolean,
): RemapStatement {
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  const where = sentinel ? ` WHERE c.${columnSql} NOT IN (-1, 0)` : ''
  return {
    sql: `UPDATE ${tableSql} AS c JOIN \`_sanitize_idmap\` AS m ON m.table_name = ? AND m.old_id = c.${columnSql} SET c.${columnSql} = m.new_id${where}`,
    params: [domain],
    label: `${table}.${column}`,
  }
}

function offsetSql(table: string, column: string): string {
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  return `SELECT GREATEST(COALESCE((SELECT MAX(\`old_id\`) FROM \`_sanitize_idmap\` WHERE \`table_name\` = ?), 0), COALESCE((SELECT MAX(${columnSql}) FROM ${tableSql} WHERE ${columnSql} > 0), 0)) AS offset`
}

function uniqueShift(table: string, column: string, domain: string): RemapStatement[] {
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  const label = `${table}.${column}`
  return [
    { sql: offsetSql(table, column), params: [domain], kind: 'offset', label },
    {
      sql: `UPDATE ${tableSql} SET ${columnSql} = ${columnSql} + ? WHERE ${columnSql} > 0`,
      params: [],
      kind: 'add',
      label,
    },
    {
      sql: `UPDATE ${tableSql} AS c JOIN \`_sanitize_idmap\` AS m ON m.table_name = ? AND m.old_id = c.${columnSql} - ? SET c.${columnSql} = m.new_id`,
      params: [domain],
      kind: 'place',
      label,
    },
  ]
}

function statementsFor(
  schema: LiveSchema,
  table: string,
  column: string,
  domain: string,
  sentinel: boolean,
): RemapStatement[] {
  const write = inUniqueIndex(schema, table, column)
    ? uniqueShift(table, column, domain)
    : [directUpdate(table, column, domain, sentinel)]
  return [...write, danglingSelect(table, column, domain, sentinel)]
}

export function remapStatements(
  schema: LiveSchema,
  entries: readonly MapEntry[],
): RemapStatement[] {
  const statements: RemapStatement[] = []
  for (const entry of entries) {
    if (entry.column === undefined || entry.action !== 'structural_remap') continue
    const sentinel = entry.remap_format === 'sentinel_location'
    if (entry.remap_format !== 'surrogate_int' && !sentinel) continue
    const live = columnOn(schema, entry.table, entry.column)
    if (live !== undefined && isGeneratedExtra(live.extra)) continue
    if (entry.column === 'id' && isSingleIdPrimaryKey(schema, entry.table)) continue
    statements.push(
      ...statementsFor(schema, entry.table, entry.column, domainFor(schema, entry), sentinel),
    )
  }
  return groupByTable(statements)
}

/** One UPDATE and one dangling count per table for non-unique foreign keys. Unique shifts stay as they are. */
export function groupByTable(statements: readonly RemapStatement[]): RemapStatement[] {
  const out: RemapStatement[] = []
  let index = 0
  while (index < statements.length) {
    const current = statements[index]
    if (current === undefined) break
    const table = current.label?.split('.')[0]
    const direct =
      current.kind === undefined && current.sql.startsWith('UPDATE') && table !== undefined
    if (!direct) {
      out.push(current)
      index += 1
      continue
    }
    const batch = [current]
    const dangling: RemapStatement[] = []
    let next = index + 1
    while (batch.length < 8 && next < statements.length) {
      const candidate = statements[next]
      if (candidate === undefined || candidate.label?.split('.')[0] !== table) break
      if (candidate.kind !== undefined) break
      if (candidate.sql.startsWith('SELECT COUNT')) dangling.push(candidate)
      else if (candidate.sql.startsWith('UPDATE')) batch.push(candidate)
      else break
      next += 1
    }
    out.push(batch.length === 1 ? current : mergedUpdate(batch))
    out.push(...mergedDangling(table ?? '', dangling))
    index = next
  }
  return out
}

function mergedUpdate(batch: readonly RemapStatement[]): RemapStatement {
  const table = batch[0]?.label?.split('.')[0] ?? ''
  const joins: string[] = []
  const sets: string[] = []
  const wheres: string[] = []
  const params: unknown[] = []
  batch.forEach((statement, alias) => {
    const column = statement.label?.split('.')[1] ?? ''
    const name = `m${alias}`
    const columnSql = quoteIdent(column)
    const sentinel = statement.sql.includes('NOT IN (-1, 0)')
      ? ` AND c.${columnSql} NOT IN (-1, 0)`
      : ''
    joins.push(
      `LEFT JOIN \`_sanitize_idmap\` AS ${name} ON ${name}.table_name = ? AND ${name}.old_id = c.${columnSql}${sentinel}`,
    )
    sets.push(`c.${columnSql} = IF(${name}.old_id IS NULL, c.${columnSql}, ${name}.new_id)`)
    wheres.push(`${name}.old_id IS NOT NULL`)
    params.push(...statement.params)
  })
  return {
    sql: `UPDATE ${quoteIdent(table)} AS c ${joins.join(' ')} SET ${sets.join(', ')} WHERE ${wheres.join(' OR ')}`,
    params,
    label: batch[0]?.label,
  }
}

/**
 * One table, one dangling query: a LEFT JOIN to each parent and one count per column. The first
 * column in map order that has a dangling value fails the run with the same text as a single check.
 */
function mergedDangling(table: string, checks: readonly RemapStatement[]): RemapStatement[] {
  const found = checks.flatMap((statement) =>
    statement.check === undefined ? [] : [{ statement, check: statement.check }],
  )
  if (found.length !== checks.length || found.length < 2) return [...checks]
  const columns = found.map(({ check }, index) => {
    const column = `c.${quoteIdent(check.column)}`
    const range = check.sentinel ? ` AND ${column} NOT IN (-1, 0)` : ''
    return {
      join: `LEFT JOIN ${quoteIdent(check.domain)} AS d${index} ON d${index}.\`id\` = ${column}`,
      sum: `SUM(${column} IS NOT NULL${range} AND d${index}.\`id\` IS NULL) AS c${index}`,
    }
  })
  return [
    {
      sql: `SELECT ${columns.map((part) => part.sum).join(', ')} FROM ${quoteIdent(table)} AS c ${columns
        .map((part) => part.join)
        .join(' ')}`,
      params: [],
      label: found[0]?.statement.label,
      countLabels: found.map(({ statement }) => statement.label ?? ''),
      parents: [...new Set(found.map(({ check }) => check.domain))],
    },
  ]
}

function countOf(value: unknown): number {
  if (typeof value === 'number') return value
  if (value === undefined || value === null) return 0
  return Number(value)
}

/** The label of the first column with a dangling value, or undefined when every column is clean. */
async function firstDangling(
  conn: SqlConn,
  statement: RemapStatement,
): Promise<string | undefined> {
  const rows = await queryRows(conn, statement.sql, statement.params)
  const row = rows[0]
  if (statement.countLabels === undefined) {
    return countOf(row?.c) === 0 ? undefined : (statement.label ?? '')
  }
  return statement.countLabels.find((_, index) => countOf(row?.[`c${index}`]) !== 0)
}

function orphanColumns(schema: LiveSchema, entries: readonly MapEntry[]): OrphanColumn[] {
  const columns: OrphanColumn[] = []
  for (const entry of entries) {
    if (entry.column === undefined || entry.action !== 'structural_remap') continue
    const sentinel = entry.remap_format === 'sentinel_location'
    if (entry.remap_format !== 'surrogate_int' && !sentinel) continue
    const live = columnOn(schema, entry.table, entry.column)
    if (live !== undefined && isGeneratedExtra(live.extra)) continue
    if (entry.column === 'id' && isSingleIdPrimaryKey(schema, entry.table)) continue
    columns.push({ entry, domain: domainFor(schema, entry), sentinel })
  }
  return columns
}

function logTallies(tallies: readonly OrphanTally[]): void {
  for (const tally of tallies) {
    logInfo(`orphan foreign key ${tally.table}.${tally.column}`, {
      cleared: tally.cleared,
      deleted: tally.deleted,
    })
  }
}

/** The statements of each table, in the order they were built. A table is one unit of work. */
export function statementsByTable(
  statements: readonly RemapStatement[],
): Map<string, RemapStatement[]> {
  const tables = new Map<string, RemapStatement[]>()
  for (const statement of statements) {
    const table = statement.label?.split('.')[0] ?? ''
    const list = tables.get(table) ?? []
    list.push(statement)
    tables.set(table, list)
  }
  return tables
}

/**
 * A table whose own id is written in this phase (an id that is not a single primary key) is read
 * by every table that checks a column against it. Those tables share a worker.
 */
function readsOfWrittenIds(
  statements: readonly RemapStatement[],
): Array<readonly [string, string]> {
  const written = new Set(
    statements
      .filter((statement) => statement.label?.endsWith('.id') && statement.parents === undefined)
      .map((statement) => statement.label?.split('.')[0] ?? ''),
  )
  const pairs: Array<readonly [string, string]> = []
  for (const statement of statements) {
    const table = statement.label?.split('.')[0]
    if (statement.parents === undefined || table === undefined) continue
    for (const parent of statement.parents) {
      if (written.has(parent) && table !== parent) pairs.push([table, parent])
    }
  }
  return pairs
}

async function applyTables(
  conn: SqlConn,
  statements: readonly RemapStatement[],
  settings: { runId: string; progress?: RunProgress; pool?: PoolOpts },
): Promise<void> {
  const byTable = statementsByTable(statements)
  const units = [...byTable].map(([name, list]) => ({
    name,
    weight: 0,
    item: [{ table: name, statements: list }],
  }))
  const weighed = await weighUnits(conn, units, settings.pool)
  const grouped = colocate(weighed, readsOfWrittenIds(statements))
  await runUnits(conn, grouped, settings.pool, {
    phase: 'remap',
    prepare: (worker) =>
      prepareSession(worker, { foreignKeys: false, uniqueChecks: true, runId: settings.runId }),
    run: async (target, unit) => {
      for (const part of unit.item) {
        await applyTable(target, part.table, part.statements, settings.progress)
      }
    },
  })
}

export async function applyRemap(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  runId: string,
  source: PackSource = 'prod-clone',
  progress?: RunProgress,
  pool?: PoolOpts,
): Promise<OrphanTally[]> {
  await assertWatermark(conn, runId)
  logInfo('apply remap')
  await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  try {
    // Orphans are settled for every table first, on this connection, so no worker reads a parent
    // that another worker is still clearing.
    const tallies = await inTransaction(conn, () =>
      enforceOrphans(
        conn,
        schema,
        orphanColumns(schema, entries),
        source,
        new Set(permutationTables(schema, entries)),
      ),
    )
    await applyTables(conn, remapStatements(schema, entries), { runId, progress, pool })
    logTallies(tallies)
    return tallies
  } finally {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1')
  }
}

async function readOffset(conn: SqlConn, statement: RemapStatement): Promise<number> {
  const rows = await queryRows(conn, statement.sql, statement.params)
  const value = rows[0]?.offset
  const offset = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(offset) ? offset : 0
}

function writtenRows(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result
  if (header === null || typeof header !== 'object' || Array.isArray(header)) return 0
  const value = (header as { affectedRows?: unknown }).affectedRows
  const count = typeof value === 'bigint' ? Number(value) : Number(value ?? 0)
  return Number.isFinite(count) ? count : 0
}

/** One table's statements in one transaction. A failed check rolls the table back and fails the run. */
async function applyTable(
  conn: SqlConn,
  table: string,
  statements: readonly RemapStatement[],
  progress?: RunProgress,
): Promise<void> {
  const started = Date.now()
  let offset = 0
  let rows = 0
  await inTransaction(conn, async () => {
    for (const statement of statements) {
      const began = Date.now()
      if (statement.kind === 'offset') offset = await readOffset(conn, statement)
      else if (statement.kind === 'add') {
        if (offset !== 0) rows += writtenRows(await conn.query(statement.sql, [offset]))
      } else if (statement.kind === 'place') {
        if (offset !== 0)
          rows += writtenRows(await conn.query(statement.sql, [...statement.params, offset]))
      } else if (statement.parents !== undefined) {
        const failing = await firstDangling(conn, statement)
        if (failing !== undefined) throw new Error(`dangling foreign key ${failing}`)
      } else rows += writtenRows(await conn.query(statement.sql, statement.params))
      logPhase({
        phase: 'statement',
        table,
        column: statement.label?.split('.')[1],
        ms: Date.now() - began,
      })
    }
  })
  const ms = Date.now() - started
  logPhase({ phase: 'remap', table, rows, ms })
  recordTable(progress, 'remap', table, ms, rows)
}
