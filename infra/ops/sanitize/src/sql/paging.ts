import { assertNotStopped } from '../parallel/workerScope.js'
import { emitProgress, type Phase, type RunProgress } from '../measure/progress.js'
import { quoteIdent, type SqlConn } from '../schema-coverage/liveSchema.js'
import { sqlPage } from './pageSize.js'
import { WRITE_PAGE } from './batchUpdate.js'

/** START TRANSACTION, run fn, COMMIT. ROLLBACK and rethrow on error. */
export async function inTransaction<T>(conn: SqlConn, fn: () => Promise<T>): Promise<T> {
  await conn.query('START TRANSACTION')
  try {
    const value = await fn()
    await conn.query('COMMIT')
    return value
  } catch (error) {
    await conn.query('ROLLBACK')
    throw error
  }
}

/** Names the phase, table and column in the process list. Identifier characters only. */
function countLabel(spec: { phase: Phase; table: string; column?: string }): string {
  const clean = (text: string): string => text.replace(/[^A-Za-z0-9_$]/g, '')
  return `/* ${spec.phase} ${clean(spec.table)}.${clean(spec.column ?? '')} */`
}

/**
 * Keyset pages by id. The handler returns how many rows it applied (default: the page length).
 * A short count fails the run. Progress is one line per committed page.
 */
export async function forEachPage(
  conn: SqlConn,
  spec: {
    phase: Phase
    table: string
    column?: string
    select: string
    where?: string
    pageSize?: number
    params?: readonly unknown[]
    /** False for a read-only pass. No transaction is opened. Default true. */
    write?: boolean
    /** Updated after each page so the lease heartbeat can report where the run is. */
    progress?: RunProgress
  },
  handler: (rows: Record<string, unknown>[]) => Promise<number | void>,
): Promise<number> {
  const pageSize = sqlPage(spec.pageSize)
  const where = spec.where === undefined ? '' : ` AND (${spec.where})`
  const params = spec.params === undefined ? [] : [...spec.params]
  const [counted] = await conn.query(
    `SELECT COUNT(*) AS n FROM ${quoteIdent(spec.table)} WHERE 1=1${where} ${countLabel(spec)}`,
    params,
  )
  const rowsTotal = readCount(counted)
  let after = '0'
  let done = 0
  const started = Date.now()
  for (;;) {
    // A worker starts no new page once the run is stopping.
    assertNotStopped()
    const [page] = await conn.query(
      `SELECT ${spec.select} FROM ${quoteIdent(spec.table)} WHERE \`id\` > ?${where} ORDER BY \`id\` LIMIT ${pageSize}`,
      [after, ...params],
    )
    const rows = asRecords(page)
    if (rows.length === 0) break
    const applied =
      spec.write === false ? await handler(rows) : await inTransaction(conn, () => handler(rows))
    done += applied ?? rows.length
    const elapsed = Math.max(1, Date.now() - started)
    const rate = Math.round((done / elapsed) * 1000)
    const fields = {
      phase: spec.phase,
      table: spec.table,
      column: spec.column,
      rows_done: done,
      rows_total: rowsTotal,
      rows_per_s: rate,
    }
    if (spec.progress !== undefined) {
      spec.progress.current = {
        phase: spec.phase,
        table: spec.table,
        rows_done: done,
        rows_total: rowsTotal,
        rows_per_s: rate,
      }
    }
    emitProgress('phase.progress', fields)
    const last = rows[rows.length - 1]
    if (last === undefined || rows.length < pageSize) break
    after = String(last.id ?? '')
  }
  if (done !== rowsTotal) throw new Error(`page count mismatch ${spec.table}`)
  return done
}

/** A statement carries at most this many bytes of JSON. mysql2 inlines values into the text. */
export const JSON_BATCH_BYTES = 8 * 1024 * 1024

function chunks(
  rows: readonly { id: string; value: string | null }[],
): { id: string; value: string | null }[][] {
  const out: { id: string; value: string | null }[][] = []
  let current: { id: string; value: string | null }[] = []
  let bytes = 0
  for (const row of rows) {
    const size = (row.value?.length ?? 0) + row.id.length
    if (current.length > 0 && (current.length >= WRITE_PAGE || bytes + size > JSON_BATCH_BYTES)) {
      out.push(current)
      current = []
      bytes = 0
    }
    current.push(row)
    bytes += size
  }
  if (current.length > 0) out.push(current)
  return out
}

/** JSON writes, at most WRITE_PAGE values and JSON_BATCH_BYTES per statement, each CAST to JSON. */
export async function updateJsonColumnPage(
  conn: SqlConn,
  table: string,
  column: string,
  rows: readonly { id: string; value: string | null }[],
): Promise<number> {
  let statements = 0
  for (const page of chunks(rows)) {
    const when = page.map(() => 'WHEN ? THEN CAST(? AS JSON)').join(' ')
    const params: unknown[] = []
    for (const row of page) params.push(row.id, row.value)
    for (const row of page) params.push(row.id)
    const ids = page.map(() => '?').join(', ')
    const id = quoteIdent('id')
    await conn.query(
      `UPDATE ${quoteIdent(table)} SET ${quoteIdent(column)} = CASE ${id} ${when} END WHERE ${id} IN (${ids})`,
      params,
    )
    statements += 1
  }
  return statements
}

function readCount(result: unknown): number {
  const rows = asRecords(result)
  const count = Number(rows[0]?.n ?? 0)
  return Number.isFinite(count) ? count : 0
}

function asRecords(result: unknown): Record<string, unknown>[] {
  if (!Array.isArray(result)) return []
  return result.filter((row) => row !== null && typeof row === 'object') as Record<
    string,
    unknown
  >[]
}
