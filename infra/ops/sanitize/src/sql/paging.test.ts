import { describe, expect, it, vi } from 'vitest'
import * as log from '../log.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { RunStop, runAsWorker, WorkerStopped } from '../parallel/workerScope.js'
import { forEachPage, inTransaction, updateJsonColumnPage } from './paging.js'

function connOf(pages: unknown[][]): { conn: SqlConn; sql: string[] } {
  const sql: string[] = []
  let select = 0
  const conn: SqlConn = {
    async query(text: string): Promise<[unknown, unknown]> {
      sql.push(text)
      if (text.startsWith('SELECT COUNT')) return [[{ n: 2 }], []]
      if (text.startsWith('SELECT')) {
        const page = pages[select] ?? []
        select += 1
        return [page, []]
      }
      return [[], []]
    },
  }
  return { conn, sql }
}

describe('paging', () => {
  it('commits one transaction per page and emits a progress line', async () => {
    const spy = vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    const { conn, sql } = connOf([[{ id: 1 }, { id: 2 }]])
    const seen: number[] = []
    const done = await forEachPage(
      conn,
      { phase: 'json_writes', table: 'cdr_patient', select: '`id` AS id', pageSize: 2 },
      async (rows) => {
        seen.push(rows.length)
      },
    )
    expect(done).toBe(2)
    expect(seen).toEqual([2])
    expect(sql.filter((line) => line === 'START TRANSACTION')).toHaveLength(1)
    expect(sql.filter((line) => line === 'COMMIT')).toHaveLength(1)
    expect(
      spy.mock.calls.some((call) => (call[1] as { event?: string }).event === 'phase.progress'),
    ).toBe(true)
    spy.mockRestore()
  })

  it('rolls back and rethrows, and a short handler fails the count', async () => {
    const { conn } = connOf([[{ id: 1 }, { id: 2 }]])
    await expect(
      inTransaction(conn, async () => {
        throw new Error('page failed')
      }),
    ).rejects.toThrow(/page failed/)
    await expect(
      forEachPage(
        conn,
        { phase: 'json_writes', table: 'cdr_patient', select: '`id` AS id', pageSize: 2 },
        async () => 1,
      ),
    ).rejects.toThrow(/page count mismatch/)
  })

  it('pages until the counted rows are covered', async () => {
    const { conn } = connOf([[{ id: 1 }], [{ id: 2 }]])
    const done = await forEachPage(
      conn,
      {
        phase: 'json_writes',
        table: 'cdr_patient',
        column: 'data',
        select: '`id` AS id',
        where: '`data` IS NOT NULL',
        pageSize: 1,
      },
      async () => undefined,
    )
    expect(done).toBe(2)
    let calls = 0
    const empty: SqlConn = {
      async query(): Promise<[unknown, unknown]> {
        calls += 1
        if (calls === 1) return [[{ n: 1 }], []]
        if (calls === 2) return [[{}], []]
        return [[], []]
      },
    }
    await expect(
      forEachPage(
        empty,
        { phase: 'pack', table: 'org', select: '`id` AS id', pageSize: 1 },
        async () => 1,
      ),
    ).resolves.toBe(1)
    const nanCount: SqlConn = {
      async query(text: string): Promise<[unknown, unknown]> {
        if (text.startsWith('SELECT COUNT')) return [[{ n: 'nope' }], []]
        return [[], []]
      },
    }
    await expect(
      forEachPage(nanCount, { phase: 'pack', table: 'org', select: '`id` AS id' }, async () => 0),
    ).resolves.toBe(0)
    const notRows: SqlConn = {
      async query(): Promise<[unknown, unknown]> {
        return ['nope' as never, []]
      },
    }
    await expect(
      forEachPage(notRows, { phase: 'pack', table: 'org', select: '`id` AS id' }, async () => 0),
    ).resolves.toBe(0)
  })

  it('writes JSON in pages of 500', async () => {
    const sql: string[] = []
    const conn: SqlConn = {
      async query(text: string): Promise<[unknown, unknown]> {
        sql.push(text)
        return [[], []]
      },
    }
    const rows = Array.from({ length: 501 }, (_, index) => ({
      id: String(index + 1),
      value: '{"a":1}',
    }))
    expect(await updateJsonColumnPage(conn, 'cdr_patient', 'data', rows)).toBe(2)
    expect(sql[0]).toContain('CAST(? AS JSON)')
    expect(sql).toHaveLength(2)
  })
})

describe('pages and a stopping run (QVR-256 slice 7)', () => {
  function twoPages(): { conn: SqlConn; statements: string[] } {
    const statements: string[] = []
    const pages = [[{ id: 1 }, { id: 2 }], [{ id: 3 }, { id: 4 }], []]
    const conn: SqlConn = {
      async query(sql: string) {
        statements.push(sql)
        if (sql.startsWith('SELECT COUNT')) return [[{ n: 4 }], []]
        return [pages.shift() ?? [], []]
      },
    }
    return { conn, statements }
  }
  const spec = {
    phase: 'json_writes' as const,
    table: 'widget',
    select: '`id` AS id',
    pageSize: 2,
    write: false,
  }

  it('starts no new page once a worker is told to stop', async () => {
    const stop = new RunStop()
    const { conn, statements } = twoPages()
    await expect(
      runAsWorker(1, stop, () =>
        forEachPage(conn, spec, async () => {
          stop.request()
        }),
      ),
    ).rejects.toBeInstanceOf(WorkerStopped)
    expect(statements.filter((sql) => sql.startsWith('SELECT `id`'))).toHaveLength(1)
  })

  it('pages to the end on the main connection, where no worker scope applies', async () => {
    const { conn } = twoPages()
    expect(await forEachPage(conn, spec, async () => undefined)).toBe(4)
  })
})
