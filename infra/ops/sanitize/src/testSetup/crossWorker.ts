import type { UnitEvent } from '../parallel/pool.js'
import { currentWorker } from '../parallel/workerScope.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'

// QVR-256 slice 7 (BH256P-1, BH256P2-1). While workers run, no statement may name a table that
// another worker owns, whether it writes that table or reads it. The R1 race was a read feeding
// a later write. The tables each worker owns are the ones the pool handed it, so this is built
// from the code's own split and table lists, not from a list written here.
//
// Allowed, and nothing else (a new read that trips this check is a stop-and-ask, not an addition):
//   1. an id-only read of a parent table for the dangling check, in a phase that writes no `id`;
//   2. `_sanitize_` helper rows: in assign, only rows keyed by the worker's own table; in the
//      later phases, read-only rows of the id map that assign finished writing;
//   3. shared lookups loaded once before any worker starts. They run on the main connection, so
//      they are never recorded here.

type Entry =
  | { kind: 'unit'; event: UnitEvent }
  | { kind: 'sql'; worker: number; sql: string; params: unknown[] }

const HELPER = /^_sanitize_/
const TABLE_AFTER = /\b(?:FROM|JOIN|UPDATE|INTO|TABLE)\s+`([A-Za-z0-9_$]+)`/gi
// One count per table: either the single-column form or the merged form with a SUM per column.
const ID_ONLY = /^SELECT (?:COUNT\(\*\) AS c|SUM\(.+?\) AS c0\b.*?) FROM `[^`]+` AS c LEFT JOIN /s
const PARENT_JOIN = /LEFT JOIN `([^`]+)` AS \w+ ON \w+\.`id` = c\./g
const WRITES = /^\s*(?:UPDATE|DELETE|INSERT)\b/i
const WRITES_ID = /\bSET\s+(?:c\.|t\.)?`id`\s*=/i

export function tablesIn(sql: string): string[] {
  const found = new Set<string>()
  for (const match of sql.matchAll(TABLE_AFTER)) {
    const name = match[1]
    if (name !== undefined && !HELPER.test(name)) found.add(name)
  }
  return [...found]
}

/** Records, per worker, the statements a phase sends and the units the worker was given. */
export class CrossWorkerRecorder {
  readonly log: Entry[] = []

  readonly onUnit = (event: UnitEvent): void => {
    this.log.push({ kind: 'unit', event })
  }

  /** Wraps a worker connection. Statements outside a worker (the main connection) are not kept. */
  wrap<T extends SqlConn>(conn: T): T {
    const inner = conn.query.bind(conn)
    const query: SqlConn['query'] = (sql, params) => {
      const worker = currentWorker()
      if (worker !== undefined) {
        this.log.push({ kind: 'sql', worker, sql, params: [...((params as unknown[]) ?? [])] })
      }
      return inner(sql, params)
    }
    return { ...conn, query } as T
  }

  /** The statements the workers sent, in the order they were sent. */
  statements(): string[] {
    return this.log.flatMap((entry) => (entry.kind === 'sql' ? [entry.sql] : []))
  }

  units(): UnitEvent[] {
    return this.log.flatMap((entry) => (entry.kind === 'unit' ? [entry.event] : []))
  }
}

function owners(units: readonly UnitEvent[]): Map<string, Set<string>> {
  const owned = new Map<string, Set<string>>()
  for (const unit of units) {
    const key = `${unit.phase}\u0000${unit.worker}`
    const tables = owned.get(key) ?? new Set<string>()
    tables.add(unit.table)
    owned.set(key, tables)
  }
  return owned
}

function helperProblem(phase: string, entry: Entry & { kind: 'sql' }, own: Set<string>): string[] {
  if (!entry.sql.includes('`_sanitize_idmap`')) return []
  if (phase === 'assign') {
    // Every id map row an assign worker reads or writes is keyed by a table that worker owns.
    const keyed = /\bm\.table_name = \?/.test(entry.sql) ? [String(entry.params[0])] : []
    const inserted = /^\s*INSERT INTO `_sanitize_idmap`/i.test(entry.sql)
      ? entry.params.filter((_, index) => index % 3 === 0).map(String)
      : []
    const foreign = [...keyed, ...inserted].filter((key) => !own.has(key))
    return foreign.length === 0
      ? []
      : [`assign: worker ${entry.worker} used id map rows for ${foreign[0]}`]
  }
  const writes = /^\s*(?:INSERT INTO|DELETE FROM|UPDATE)\s+`_sanitize_idmap`/i.test(entry.sql)
  return writes ? [`${phase}: worker ${entry.worker} wrote the id map`] : []
}

function tableProblems(phase: string, entry: Entry & { kind: 'sql' }, own: Set<string>): string[] {
  const idOnly = ID_ONLY.test(entry.sql)
  const parents = idOnly ? [...entry.sql.matchAll(PARENT_JOIN)].map((match) => match[1]) : []
  const problems: string[] = []
  for (const table of tablesIn(entry.sql)) {
    if (own.has(table)) continue
    if (parents.includes(table) && !WRITES_ID.test(entry.sql)) continue
    const verb = WRITES.test(entry.sql) ? 'wrote' : 'read'
    problems.push(`${phase}: worker ${entry.worker} ${verb} ${table}, which it does not own`)
  }
  if (phase !== 'assign' && WRITES_ID.test(entry.sql) && /^\s*UPDATE/i.test(entry.sql)) {
    const target = /^\s*UPDATE\s+`([^`]+)`/i.exec(entry.sql)?.[1]
    if (target !== undefined && !idOnly)
      problems.push(`${phase}: worker ${entry.worker} wrote ${target}.id`)
  }
  return problems
}

/** Every statement that breaks the rules above. An empty list is a pass. */
export function crossWorkerViolations(recorder: CrossWorkerRecorder): string[] {
  const owned = owners(recorder.units())
  const phaseOf = new Map<number, string>()
  const problems: string[] = []
  for (const entry of recorder.log) {
    if (entry.kind === 'unit') {
      phaseOf.set(entry.event.worker, entry.event.phase)
      continue
    }
    const phase = phaseOf.get(entry.worker) ?? 'unknown'
    const own = owned.get(`${phase}\u0000${entry.worker}`) ?? new Set<string>()
    problems.push(...tableProblems(phase, entry, own), ...helperProblem(phase, entry, own))
  }
  return [...new Set(problems)]
}
