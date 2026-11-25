import { logSafeError } from '../log.js'
import type { Phase } from '../measure/progress.js'
import { queryRows, quoteIdent, type SqlConn } from '../schema-coverage/liveSchema.js'
import { assertWatermark } from '../sql/watermark.js'
import {
  assertNotStopped,
  runAsWorker,
  WorkerStopped,
  type RunStop,
  type StopCheck,
} from './workerScope.js'

/** The most workers a phase may use. A constant, not an environment variable or a task override. */
export const MAX_WORKERS = 4

/** A worker connection. `close` is absent on a test double. */
export interface WorkerConn extends SqlConn {
  close?: () => Promise<void>
}

export interface PoolOpts {
  /** Opens another connection to the proven clone. Absent means every phase stays on one connection. */
  connect?: () => Promise<WorkerConn>
  /** Test-only cap. Production omits it. It is clamped to 1 through MAX_WORKERS. */
  workers?: number
  stop?: RunStop
  /** Test hook: called as a worker starts each unit, so a test can learn the split. */
  onUnit?: (event: UnitEvent) => void
}

export interface UnitEvent {
  phase: string
  worker: number
  table: string
}

/** One table, or a set of tables that must share a worker, and how heavy it is. */
export interface Unit<T> {
  name: string
  weight: number
  item: T
}

export function resolveWorkers(requested?: number): number {
  const wanted = requested === undefined ? MAX_WORKERS : Math.floor(requested)
  return Math.max(1, Math.min(MAX_WORKERS, Number.isFinite(wanted) ? wanted : 1))
}

/** How many workers a phase with `units` units would use. 1 means the main connection. */
export function workersFor(pool: PoolOpts | undefined, units: number): number {
  if (pool?.connect === undefined) return 1
  return Math.min(resolveWorkers(pool.workers), units)
}

function byNameThenWeight<T>(left: Unit<T>, right: Unit<T>): number {
  if (left.weight !== right.weight) return right.weight - left.weight
  if (left.name < right.name) return -1
  return left.name > right.name ? 1 : 0
}

/**
 * Largest first, ties by table name, each unit to the worker with the least work so far (the
 * lowest number on a tie). The same units give the same split on every run.
 */
export function splitUnits<T>(units: readonly Unit<T>[], workers: number): Unit<T>[][] {
  const lists: Unit<T>[][] = Array.from({ length: workers }, () => [])
  const load: number[] = Array.from({ length: workers }, () => 0)
  for (const unit of [...units].sort(byNameThenWeight)) {
    let target = 0
    for (let index = 1; index < workers; index += 1) {
      if ((load[index] ?? 0) < (load[target] ?? 0)) target = index
    }
    lists[target]?.push(unit)
    load[target] = (load[target] ?? 0) + Math.max(1, unit.weight)
  }
  return lists
}

/** Joins units that must run on the same worker, such as a table and the table whose id it reads. */
export function colocate<T>(
  units: readonly Unit<T[]>[],
  pairs: readonly (readonly [string, string])[],
): Unit<T[]>[] {
  const parent = new Map<string, string>(units.map((unit) => [unit.name, unit.name]))
  const find = (name: string): string => {
    let root = name
    while (parent.get(root) !== root && parent.has(root)) root = parent.get(root) as string
    return root
  }
  for (const [left, right] of pairs) {
    if (!parent.has(left) || !parent.has(right)) continue
    const a = find(left)
    const b = find(right)
    if (a !== b) parent.set(a < b ? b : a, a < b ? a : b)
  }
  const merged = new Map<string, Unit<T[]>>()
  for (const unit of units) {
    const root = find(unit.name)
    const into = merged.get(root)
    if (into === undefined)
      merged.set(root, { name: root, weight: unit.weight, item: [...unit.item] })
    else {
      into.weight += unit.weight
      into.item.push(...unit.item)
    }
  }
  return [...merged.values()]
}

/** A worker that changes no session setting still proves it is on the same clone before it writes. */
export async function prepareWatermark(conn: SqlConn, runId: string): Promise<() => Promise<void>> {
  await assertWatermark(conn, runId)
  return async () => undefined
}

/**
 * Sets each unit's weight to its table's row count. Only a parallel phase pays for the counts,
 * since the weights only decide the split. A unit is named for its table.
 */
export async function weighUnits<T>(
  conn: SqlConn,
  units: readonly Unit<T>[],
  pool: PoolOpts | undefined,
): Promise<Unit<T>[]> {
  if (workersFor(pool, units.length) <= 1) return [...units]
  const weighed: Unit<T>[] = []
  for (const unit of units) {
    const rows = await queryRows(conn, `SELECT COUNT(*) AS row_count FROM ${quoteIdent(unit.name)}`)
    weighed.push({ ...unit, weight: Number(rows[0]?.row_count ?? 0) })
  }
  return weighed
}

export interface SessionPlan {
  foreignKeys: boolean
  uniqueChecks: boolean
  runId: string
}

/**
 * Per-connection settings for the primary-key rewrite and the foreign-key remap. READ COMMITTED
 * keeps the shared id map from taking gap locks that another worker's inserts would wait on.
 * Returns the function that puts the settings back.
 */
export async function prepareSession(
  conn: SqlConn,
  plan: SessionPlan,
): Promise<() => Promise<void>> {
  await assertWatermark(conn, plan.runId)
  const rows = await queryRows(conn, 'SELECT @@transaction_isolation AS level')
  const level = String(rows[0]?.level ?? 'REPEATABLE-READ').replace(/[^A-Z-]/g, '')
  await conn.query("SET SESSION transaction_isolation = 'READ-COMMITTED'")
  if (!plan.foreignKeys) await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  if (!plan.uniqueChecks) await conn.query('SET unique_checks = 0')
  return async () => {
    if (!plan.uniqueChecks) await conn.query('SET unique_checks = 1')
    if (!plan.foreignKeys) await conn.query('SET FOREIGN_KEY_CHECKS = 1')
    await conn.query(`SET SESSION transaction_isolation = '${level}'`)
  }
}

export interface Hooks<T> {
  /** The phase these units belong to. */
  phase: Phase
  /** Run on each worker connection before its first unit. Returns the function that undoes it. */
  prepare?: (conn: SqlConn) => Promise<() => Promise<void>>
  run: (conn: SqlConn, unit: Unit<T>) => Promise<void>
}

interface Failure {
  name: string
  error: unknown
}

/** The error to report: a real failure over a stop, and among real failures the first table by name. */
function chosen(failures: readonly Failure[]): unknown {
  const real = failures.filter((failure) => !(failure.error instanceof WorkerStopped))
  const pool = real.length > 0 ? real : failures
  const [first] = [...pool].sort((left, right) => (left.name < right.name ? -1 : 1))
  return first?.error
}

interface Loop<T> {
  conn: SqlConn
  worker: number
  list: readonly Unit<T>[]
  hooks: Hooks<T>
  observe: PoolOpts['onUnit']
  failures: Failure[]
  abort: () => void
}

async function workerLoop<T>(loop: Loop<T>): Promise<void> {
  for (const unit of loop.list) {
    try {
      assertNotStopped()
      loop.observe?.({ phase: loop.hooks.phase, worker: loop.worker, table: unit.name })
      await loop.hooks.run(loop.conn, unit)
    } catch (error) {
      loop.failures.push({ name: unit.name, error })
      loop.abort()
      return
    }
  }
}

async function closeAll(
  conns: readonly WorkerConn[],
  restores: readonly (() => Promise<void>)[],
): Promise<unknown> {
  let first: unknown
  for (const [index, conn] of conns.entries()) {
    try {
      await restores[index]?.()
    } catch (error) {
      first ??= error
      logSafeError('worker session restore failed', error, { worker: index + 1 })
    }
    try {
      await conn.close?.()
    } catch (error) {
      first ??= error
      logSafeError('worker close failed', error, { worker: index + 1 })
    }
  }
  return first
}

async function parallel<T>(
  units: readonly Unit<T>[],
  workers: number,
  pool: PoolOpts & { connect: () => Promise<WorkerConn> },
  hooks: Hooks<T>,
): Promise<void> {
  const conns: WorkerConn[] = []
  const restores: Array<() => Promise<void>> = []
  const failures: Failure[] = []
  let aborted = false
  const check: StopCheck = {
    get stopped() {
      return aborted || pool.stop?.stopped === true
    },
  }
  let opening: unknown
  try {
    for (let index = 0; index < workers; index += 1) {
      const conn = await pool.connect()
      conns.push(conn)
      restores.push((await hooks.prepare?.(conn)) ?? (async () => undefined))
    }
    const lists = splitUnits(units, workers)
    await Promise.all(
      lists.map((list, index) =>
        runAsWorker(index + 1, check, () =>
          workerLoop({
            conn: conns[index] as WorkerConn,
            worker: index + 1,
            list,
            hooks,
            observe: pool.onUnit,
            failures,
            abort: () => {
              aborted = true
            },
          }),
        ),
      ),
    )
  } catch (error) {
    opening = error
  }
  const cleanup = await closeAll(conns, restores)
  if (opening !== undefined) throw opening
  if (failures.length > 0) {
    for (const failure of failures) {
      logSafeError('worker task failed', failure.error, { table: failure.name })
    }
    throw chosen(failures)
  }
  if (cleanup !== undefined) throw cleanup
}

/**
 * Runs each unit once. With one worker, or no way to open another connection, every unit runs on
 * `main` in the order given, as it did before. With more, units are split by `splitUnits`, each
 * worker opens its own connection, and the first failure stops new work, waits for every worker
 * to settle, and fails the phase with one error chosen by table name.
 */
export async function runUnits<T>(
  main: SqlConn,
  units: readonly Unit<T>[],
  pool: PoolOpts | undefined,
  hooks: Hooks<T>,
): Promise<void> {
  const workers = workersFor(pool, units.length)
  if (workers <= 1 || pool?.connect === undefined) {
    for (const unit of units) await hooks.run(main, unit)
    return
  }
  const work = parallel(units, workers, { ...pool, connect: pool.connect }, hooks)
  pool.stop?.track(work)
  await work
}
