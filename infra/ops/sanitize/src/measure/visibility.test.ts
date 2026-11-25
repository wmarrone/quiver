import { describe, expect, it, vi } from 'vitest'
import * as log from '../log.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { PHASE_KEYS, logCloneShape, logPhase } from './visibility.js'

describe('visibility lines', () => {
  it('records only phase, table, column, rows, and milliseconds', () => {
    const spy = vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    logPhase({ phase: 'statement', table: 'patient', column: 'id', rows: 4, ms: 12 })
    const fields = spy.mock.calls[0]?.[1] as Record<string, unknown>
    expect(Object.keys(fields).sort()).toEqual(['column', 'ms', 'phase', 'rows', 'table'])
    logPhase({
      phase: 'remap',
      event: 'phase.end',
      table: 'patient',
      column: 'id',
      rows: 4,
      rows_done: 4,
      rows_total: 4,
      rows_per_s: 1,
      worker: 1,
      ms: 12,
    })
    expect(Object.keys(spy.mock.calls[1]?.[1] as object).sort()).toEqual([...PHASE_KEYS].sort())
    logPhase({ phase: 'digest', ms: 0 })
    expect(Object.keys(spy.mock.calls[2]?.[1] as object).sort()).toEqual(['ms', 'phase'])
    spy.mockRestore()
  })

  it('reads row counts and digest timings and survives a missing table', async () => {
    const seen: string[] = []
    const conn: SqlConn = {
      async query(sql: string): Promise<[unknown, unknown]> {
        seen.push(sql)
        if (sql.includes('information_schema'))
          return [[{ table_rows: 4 }, { table_name: 'patient' }], []]
        return [
          [
            { digest: 12, timer: 9 },
            { digest: 'abcd', timer: 4_000_000_000n },
            { digest: 'ee', timer: Number.NaN },
            { digest: 'not-a-digest', timer: 1 },
          ],
          [],
        ]
      },
    }
    const spy = vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    await logCloneShape(conn)
    const digest = spy.mock.calls.find(
      (call) => call[0] === 'digest' && (call[1] as { column?: string }).column === 'abcd',
    )
    expect((digest?.[1] as { ms?: number }).ms).toBe(4)
    spy.mockRestore()
    expect(seen.some((sql) => sql.includes('DIGEST'))).toBe(true)
    expect(seen.some((sql) => sql.includes('DIGEST_TEXT'))).toBe(false)
    await logCloneShape({
      async query() {
        throw new Error('absent')
      },
    })
  })
})
