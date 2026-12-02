import { afterEach, describe, expect, it, vi } from 'vitest'
import * as log from '../log.js'
import {
  colocate,
  MAX_WORKERS,
  prepareSession,
  prepareWatermark,
  resolveWorkers,
  runUnits,
  splitUnits,
  weighUnits,
  workersFor,
  type PoolOpts,
  type Unit,
  type WorkerConn,
} from './pool.js'
import { currentWorker, RunStop, WorkerStopped } from './workerScope.js'

afterEach(() => vi.restoreAllMocks())

const unit = (name: string, weight = 0): Unit<string> => ({ name, weight, item: name })

interface Fake {
  conn: WorkerConn
  sql: string[]
  closed: () => boolean
}

function fake(answer?: (sql: string) => unknown[]): Fake {
  const sql: string[] = []
  let closed = false
  return {
    sql,
    closed: () => closed,
    conn: {
      async query(statement: string) {
        sql.push(statement)
        return [answer?.(statement) ?? [], []]
      },
      async close() {
        closed = true
      },
    },
  }
}

function pooled(count: number, extra: Partial<PoolOpts> = {}): { pool: PoolOpts; made: Fake[] } {
  const made: Fake[] = []
  const pool: PoolOpts = {
    workers: count,
    connect: async () => {
      const next = fake()
      made.push(next)
      return next.conn
    },
    ...extra,
  }
  return { pool, made }
}

describe('worker cap', () => {
  it('is a constant between 1 and 8, and clamps any request into 1 through the cap', () => {
    expect(MAX_WORKERS).toBeGreaterThanOrEqual(1)
    expect(MAX_WORKERS).toBeLessThanOrEqual(8)
    expect(resolveWorkers()).toBe(MAX_WORKERS)
    expect(resolveWorkers(0)).toBe(1)
    expect(resolveWorkers(-3)).toBe(1)
    expect(resolveWorkers(2.9)).toBe(2)
    expect(resolveWorkers(99)).toBe(MAX_WORKERS)
    expect(resolveWorkers(Number.NaN)).toBe(1)
  })

  it('uses one connection without a connect function, and never more workers than units', () => {
    expect(workersFor(undefined, 10)).toBe(1)
    expect(workersFor({ workers: 4 }, 10)).toBe(1)
    const connect = async () => fake().conn
    expect(workersFor({ connect }, 10)).toBe(MAX_WORKERS)
    expect(workersFor({ connect, workers: 4 }, 2)).toBe(2)
  })
})

describe('splitting units', () => {
  const units = [unit('d', 5), unit('a', 1), unit('c', 5), unit('b', 3), unit('e', 1)]

  it('gives the same split for the same units in any order', () => {
    const names = (lists: Unit<string>[][]) => lists.map((list) => list.map((item) => item.name))
    const split = names(splitUnits(units, 2))
    expect(names(splitUnits([...units].reverse(), 2))).toEqual(split)
    expect(split).toEqual([
      ['c', 'b'],
      ['d', 'a', 'e'],
    ])
  })

  it('puts a heavy unit alone when it outweighs the rest', () => {
    const lists = splitUnits([unit('big', 100), unit('x', 1), unit('y', 1)], 2)
    expect(lists[0]?.map((item) => item.name)).toEqual(['big'])
    expect(lists[1]?.map((item) => item.name)).toEqual(['x', 'y'])
  })

  it('keeps tables that must share a worker in one unit', () => {
    const merged = colocate(
      [
        { name: 'a', weight: 1, item: ['a'] },
        { name: 'b', weight: 2, item: ['b'] },
        { name: 'c', weight: 4, item: ['c'] },
      ],
      [
        ['b', 'a'],
        ['c', 'b'],
        ['a', 'missing'],
      ],
    )
    expect(merged).toEqual([{ name: 'a', weight: 7, item: ['a', 'b', 'c'] }])
    const apart = colocate([{ name: 'a', weight: 1, item: ['a'] }], [])
    expect(apart).toHaveLength(1)
  })
})

describe('running units', () => {
  it('runs every unit on the main connection, in order, when there is one worker', async () => {
    const main = fake()
    const ran: string[] = []
    await runUnits(main.conn, [unit('b'), unit('a')], undefined, {
      phase: 'assign',
      run: async (conn, item) => {
        expect(conn).toBe(main.conn)
        expect(currentWorker()).toBeUndefined()
        ran.push(item.name)
      },
    })
    expect(ran).toEqual(['b', 'a'])
  })

  it('opens one connection per worker, runs each unit once on a worker, and closes them', async () => {
    const main = fake()
    const { pool, made } = pooled(3)
    const seen: Array<{ name: string; worker: number | undefined; conn: unknown }> = []
    const events: string[] = []
    await runUnits(
      main.conn,
      ['a', 'b', 'c', 'd', 'e'].map((name) => unit(name, 1)),
      {
        ...pool,
        onUnit: (event) => events.push(`${event.phase}:${event.worker}:${event.table}`),
      },
      {
        phase: 'remap',
        prepare: async (conn) => {
          await conn.query('PREPARE')
          return async () => {
            await conn.query('RESTORE')
          }
        },
        run: async (conn, item) => {
          seen.push({ name: item.name, worker: currentWorker(), conn })
        },
      },
    )
    expect(made).toHaveLength(3)
    expect(seen.map((item) => item.name).sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
    for (const item of seen) {
      expect(item.worker).toBeGreaterThanOrEqual(1)
      expect(made.map((next) => next.conn)).toContain(item.conn)
    }
    expect(main.sql).toEqual([])
    for (const next of made) {
      expect(next.sql).toEqual(['PREPARE', 'RESTORE'])
      expect(next.closed()).toBe(true)
    }
    expect(events).toHaveLength(5)
    expect(events[0]).toMatch(/^remap:\d:/)
  })

  it('stops new work on the first failure and reports the first table by name', async () => {
    let written = ''
    vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string) => {
      written += chunk
      return true
    }) as never)
    const { pool, made } = pooled(2)
    const started: string[] = []
    await expect(
      runUnits(fake().conn, [unit('a', 9), unit('b', 9), unit('c', 1), unit('d', 1)], pool, {
        phase: 'json_writes',
        run: async (_conn, item) => {
          started.push(item.name)
          if (item.name === 'a' || item.name === 'b') throw new Error(`fail ${item.name}`)
        },
      }),
    ).rejects.toThrow('fail a')
    // Both workers failed on their first unit, so neither started its second.
    expect(started.sort()).toEqual(['a', 'b'])
    for (const next of made) expect(next.closed()).toBe(true)
    expect(written).toContain('worker task failed {"table":"a"')
  })

  it('does not start a second unit on a worker after a peer failed', async () => {
    vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    const { pool } = pooled(2)
    const started: string[] = []
    let failNow: () => void = () => undefined
    const gate = new Promise<void>((resolve) => (failNow = resolve))
    await expect(
      runUnits(fake().conn, [unit('a', 5), unit('b', 5), unit('c', 1)], pool, {
        phase: 'assign',
        run: async (_conn, item) => {
          started.push(item.name)
          if (item.name === 'a') {
            failNow()
            throw new Error('boom')
          }
          await gate
          await new Promise((resolve) => setTimeout(resolve, 5))
        },
      }),
    ).rejects.toThrow('boom')
    expect(started).not.toContain('c')
  })

  it('prefers a real failure over a worker that only stopped', async () => {
    vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    const { pool } = pooled(2)
    await expect(
      runUnits(fake().conn, [unit('a', 9), unit('b', 9)], pool, {
        phase: 'assign',
        run: async (_conn, item) => {
          if (item.name === 'a') throw new WorkerStopped()
          throw new Error('real')
        },
      }),
    ).rejects.toThrow('real')
  })

  it('starts no new unit after SIGTERM and closes every connection before it returns', async () => {
    const stop = new RunStop()
    const { pool, made } = pooled(2, { stop })
    const started: string[] = []
    const running = runUnits(
      fake().conn,
      [unit('a', 9), unit('b', 9), unit('c', 1), unit('d', 1)],
      pool,
      {
        phase: 'assign',
        run: async (_conn, item) => {
          started.push(item.name)
          stop.request()
          await new Promise((resolve) => setTimeout(resolve, 5))
        },
      },
    )
    await expect(running).rejects.toBeInstanceOf(WorkerStopped)
    const settledAfter = await stop.settled(1000)
    expect(settledAfter).toBe(true)
    expect(started).toEqual(['a'])
    for (const next of made) expect(next.closed()).toBe(true)
  })

  it('closes the connections it opened when a later connection fails', async () => {
    const first = fake()
    let calls = 0
    const pool: PoolOpts = {
      workers: 2,
      connect: async () => {
        calls += 1
        if (calls === 2) throw new Error('refused')
        return first.conn
      },
    }
    await expect(
      runUnits(fake().conn, [unit('a'), unit('b')], pool, {
        phase: 'assign',
        run: async () => undefined,
      }),
    ).rejects.toThrow('refused')
    expect(first.closed()).toBe(true)
  })

  it('reports a failed restore or close when nothing else failed', async () => {
    vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    const bad: WorkerConn = {
      async query() {
        return [[], []]
      },
      async close() {
        throw new Error('close failed')
      },
    }
    await expect(
      runUnits(
        fake().conn,
        [unit('a'), unit('b')],
        { workers: 2, connect: async () => bad },
        {
          phase: 'assign',
          prepare: async () => async () => {
            throw new Error('restore failed')
          },
          run: async () => undefined,
        },
      ),
    ).rejects.toThrow('restore failed')
  })

  it('works with a connection that has no close', async () => {
    const quiet: WorkerConn = {
      async query() {
        return [[], []]
      },
    }
    await runUnits(
      fake().conn,
      [unit('a'), unit('b')],
      { workers: 2, connect: async () => quiet },
      {
        phase: 'assign',
        run: async () => undefined,
      },
    )
  })
})

describe('worker sessions', () => {
  it('checks the watermark, relaxes the checks, and puts every setting back', async () => {
    const worker = fake((sql) => {
      if (sql.startsWith('SELECT `run_id`')) return [{ run_id: 'run' }]
      if (sql.includes('@@transaction_isolation')) return [{ level: 'REPEATABLE-READ' }]
      return []
    })
    const restore = await prepareSession(worker.conn, {
      foreignKeys: false,
      uniqueChecks: false,
      runId: 'run',
    })
    expect(worker.sql).toContain("SET SESSION transaction_isolation = 'READ-COMMITTED'")
    expect(worker.sql).toContain('SET FOREIGN_KEY_CHECKS = 0')
    expect(worker.sql).toContain('SET unique_checks = 0')
    await restore()
    expect(worker.sql.slice(-3)).toEqual([
      'SET unique_checks = 1',
      'SET FOREIGN_KEY_CHECKS = 1',
      "SET SESSION transaction_isolation = 'REPEATABLE-READ'",
    ])
  })

  it('leaves a check alone when the phase keeps it on, and refuses a wrong watermark', async () => {
    const worker = fake((sql) => {
      if (sql.startsWith('SELECT `run_id`')) return [{ run_id: 'run' }]
      return [{ level: 'READ-COMMITTED' }]
    })
    const restore = await prepareSession(worker.conn, {
      foreignKeys: true,
      uniqueChecks: true,
      runId: 'run',
    })
    await restore()
    expect(worker.sql.some((sql) => sql.includes('FOREIGN_KEY_CHECKS'))).toBe(false)
    const missing = fake()
    await expect(prepareWatermark(missing.conn, 'run')).rejects.toThrow(/watermark missing/)
    const ok = fake((sql) => (sql.startsWith('SELECT `run_id`') ? [{ run_id: 'run' }] : []))
    await (
      await prepareWatermark(ok.conn, 'run')
    )()
  })

  it('counts rows for the split only when the phase is parallel', async () => {
    const main = fake(() => [{ row_count: 7 }])
    const units = [unit('a'), unit('b')]
    expect(await weighUnits(main.conn, units, undefined)).toEqual(units)
    expect(main.sql).toEqual([])
    const weighed = await weighUnits(main.conn, units, {
      workers: 2,
      connect: async () => fake().conn,
    })
    expect(weighed.map((item) => item.weight)).toEqual([7, 7])
    expect(main.sql[0]).toBe('SELECT COUNT(*) AS row_count FROM `a`')
  })
})
