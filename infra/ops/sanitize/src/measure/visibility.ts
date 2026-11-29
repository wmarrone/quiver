import { logInfo } from '../log.js'
import { currentWorker } from '../parallel/workerScope.js'
import { queryRows, type SqlConn } from '../schema-coverage/liveSchema.js'

export interface PhaseFields {
  phase: string
  event?: string
  table?: string
  column?: string
  rows?: number
  rows_done?: number
  rows_total?: number
  rows_per_s?: number
  worker?: number
  ms?: number
}

export const PHASE_KEYS = [
  'phase',
  'event',
  'table',
  'column',
  'rows',
  'rows_done',
  'rows_total',
  'rows_per_s',
  'worker',
  'ms',
] as const

/** A timing line. Only phase, table, column, row count, and milliseconds. */
export function logPhase(fields: PhaseFields): void {
  const line: Record<string, string | number> = {}
  // A line written inside a worker names its worker. The main connection's lines carry none.
  const named: PhaseFields = { ...fields, worker: fields.worker ?? currentWorker() }
  for (const key of PHASE_KEYS) {
    const value = named[key]
    if (value !== undefined) line[key] = value
  }
  logInfo(fields.phase, line)
}

async function logRows(conn: SqlConn): Promise<void> {
  const started = Date.now()
  const counts = await queryRows(
    conn,
    'SELECT table_name, table_rows FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_rows DESC LIMIT 5',
  )
  for (const row of counts) {
    logPhase({
      phase: 'rows',
      table: String(row.table_name ?? ''),
      rows: Number(row.table_rows ?? 0),
      ms: Date.now() - started,
    })
  }
}

/** performance_schema SUM_TIMER_WAIT is picoseconds. */
function timerMs(timer: unknown): number {
  const picoseconds = typeof timer === 'bigint' ? Number(timer) : Number(timer ?? 0)
  if (!Number.isFinite(picoseconds)) return 0
  return Math.round(picoseconds / 1_000_000_000)
}

async function logDigests(conn: SqlConn): Promise<void> {
  const started = Date.now()
  const digests = await queryRows(
    conn,
    'SELECT DIGEST AS digest, SUM_TIMER_WAIT AS timer FROM performance_schema.events_statements_summary_by_digest ORDER BY SUM_TIMER_WAIT DESC LIMIT 10',
  )
  for (const row of digests) {
    const digest = typeof row.digest === 'string' ? row.digest : ''
    if (!/^[0-9a-f]*$/.test(digest)) continue
    logPhase({ phase: 'digest', column: digest, ms: timerMs(row.timer) })
  }
  if (digests.length === 0) logPhase({ phase: 'digest', ms: Date.now() - started })
}

/** Largest-table counts and digest timings. A missing performance_schema table does not fail the run. */
export async function logCloneShape(conn: SqlConn): Promise<void> {
  try {
    await logRows(conn)
  } catch {
    logPhase({ phase: 'rows', ms: 0 })
  }
  try {
    await logDigests(conn)
  } catch {
    logPhase({ phase: 'digest', ms: 0 })
  }
}
