import { SCHEMA_NAME } from '../ident.js'
import { logPhase, type PhaseFields } from './visibility.js'

export const PHASES = [
  'clone',
  'rotate_password',
  'connect',
  'probe',
  'schema',
  'preflight',
  'coverage',
  'json_walk',
  'scan',
  'delete_rows',
  'assign',
  'remap',
  'slug_remap',
  'json_path_remap',
  'polymorphic',
  'composite',
  'column_writes',
  'json_writes',
  'secrets_null',
  'smoke',
  'pack',
] as const

export type Phase = (typeof PHASES)[number]
export type ProgressEvent = 'phase.start' | 'phase.end' | 'phase.progress'

const JSON_PHASES = new Set<Phase>(['json_walk', 'json_path_remap', 'json_writes'])
const PATH = /^(?:[a-z][a-z0-9_]*)(?:\.[a-z][a-z0-9_]*|\.<other>)*$/

export interface ProgressFields {
  phase: Phase
  table?: string
  column?: string
  rows_done?: number
  rows_total?: number
  rows_per_s?: number
  ms?: number
  rows?: number
  worker?: number
}

export interface PhaseTotal {
  ms: number
  rows: number
}

/** The phase and page the run is in now. Read by the lease heartbeat. */
export interface CurrentProgress {
  phase: Phase
  table?: string
  rows_done?: number
  rows_total?: number
  rows_per_s?: number
}

/**
 * Filled as phases run, so a failed or aborted run can still report what it reached. A phase that
 * threw is still counted, for the time it ran.
 */
export interface RunProgress {
  totals: Partial<Record<Phase, PhaseTotal>>
  /** Per-table timings, keyed `phase.table`. Written into the pack manifest. */
  tables: Record<string, PhaseTotal>
  current: CurrentProgress | null
  cloneReadyAt: string | null
  writesStartAt: string | null
}

export function createRunProgress(): RunProgress {
  return { totals: {}, tables: {}, current: null, cloneReadyAt: null, writesStartAt: null }
}

/** Adds one table's time to the run record. A table name that is not a schema name is dropped. */
export function recordTable(
  progress: RunProgress | undefined,
  phase: Phase,
  table: string,
  ms: number,
  rows: number,
): void {
  if (progress === undefined || !SCHEMA_NAME.test(table)) return
  const key = `${phase}.${table}`
  const prior = progress.tables[key]
  progress.tables[key] = { ms: (prior?.ms ?? 0) + ms, rows: (prior?.rows ?? 0) + rows }
}

function finite(value: number | undefined): boolean {
  return value === undefined || Number.isFinite(value)
}

function nameOk(phase: Phase, column: string | undefined): boolean {
  if (column === undefined) return true
  if (JSON_PHASES.has(phase)) return PATH.test(column)
  return SCHEMA_NAME.test(column)
}

/** Validates, then writes through logPhase. Drops a bad line. Never throws. */
export function emitProgress(event: ProgressEvent, fields: ProgressFields): void {
  try {
    if (!(PHASES as readonly string[]).includes(fields.phase)) return
    if (!finite(fields.rows_done) || !finite(fields.rows_total) || !finite(fields.rows_per_s))
      return
    if (!finite(fields.ms) || !finite(fields.rows) || !finite(fields.worker)) return
    if (fields.table !== undefined && !SCHEMA_NAME.test(fields.table)) return
    if (!nameOk(fields.phase, fields.column)) return
    const line: PhaseFields = { phase: fields.phase, event }
    if (fields.table !== undefined) line.table = fields.table
    if (fields.column !== undefined) line.column = fields.column
    if (fields.rows_done !== undefined) line.rows_done = fields.rows_done
    if (fields.rows_total !== undefined) line.rows_total = fields.rows_total
    if (fields.rows_per_s !== undefined) line.rows_per_s = fields.rows_per_s
    if (fields.ms !== undefined) line.ms = fields.ms
    if (fields.rows !== undefined) line.rows = fields.rows
    if (fields.worker !== undefined) line.worker = fields.worker
    logPhase(line)
  } catch {
    // A telemetry failure must not fail the run.
  }
}

export async function timed<T>(
  phase: Phase,
  fn: () => Promise<T>,
  progress?: RunProgress,
  rowsOf?: (result: T) => number,
): Promise<T> {
  const started = Date.now()
  if (progress !== undefined) progress.current = { phase }
  emitProgress('phase.start', { phase })
  let rows = 0
  try {
    const result = await fn()
    rows = rowsOf?.(result) ?? 0
    return result
  } finally {
    const ms = Date.now() - started
    emitProgress('phase.end', { phase, ms, rows })
    if (progress !== undefined) {
      const prior = progress.totals[phase]
      progress.totals[phase] = { ms: (prior?.ms ?? 0) + ms, rows: (prior?.rows ?? 0) + rows }
    }
  }
}
