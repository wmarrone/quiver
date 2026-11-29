import { describe, expect, it, vi } from 'vitest'
import * as log from '../log.js'
import { PHASES, createRunProgress, emitProgress, timed } from './progress.js'
import { PHASE_KEYS } from './visibility.js'

describe('emitProgress', () => {
  it('writes start and end through logPhase and drops a value, a row id, or a raw key', async () => {
    const spy = vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    for (const phase of PHASES) {
      emitProgress('phase.start', { phase })
      emitProgress('phase.end', { phase, ms: 4, rows: 2 })
    }
    const ends = spy.mock.calls.filter(
      (call) => (call[1] as { event?: string }).event === 'phase.end',
    )
    expect(ends).toHaveLength(PHASES.length)
    const full = spy.mock.calls.find((call) => call[0] === 'slug_remap')
    expect(
      Object.keys(full?.[1] as object).every((key) =>
        (PHASE_KEYS as readonly string[]).includes(key),
      ),
    ).toBe(true)

    const before = spy.mock.calls.length
    emitProgress('phase.progress', { phase: 'slug_remap', table: 'not a table', rows_done: 1 })
    emitProgress('phase.progress', { phase: 'remap', column: '1', rows_done: 1 })
    emitProgress('phase.progress', {
      phase: 'json_writes',
      column: 'payload.SecretKey',
      rows_done: 1,
    })
    emitProgress('phase.progress', {
      phase: 'json_writes',
      column: 'payload.<other>',
      rows_done: 1,
      rows_total: 2,
    })
    emitProgress('phase.end', { phase: 'pack', ms: Number.NaN })
    expect(spy.mock.calls.length).toBe(before + 1)
    const kept = spy.mock.calls.at(-1)?.[1] as { column?: string }
    expect(kept.column).toBe('payload.<other>')

    const progress = createRunProgress()
    await timed(
      'delete_rows',
      async () => 3,
      progress,
      (rows) => rows,
    )
    await timed('delete_rows', async () => undefined)
    expect(progress.totals.delete_rows?.rows).toBe(3)
    expect(progress.totals.delete_rows?.ms).toBeGreaterThanOrEqual(0)
    emitProgress('phase.progress', {
      phase: 'assign',
      table: 'org',
      column: 'id',
      rows_done: 1,
      rows_total: 2,
      rows_per_s: 3,
      worker: 1,
    })
    spy.mockImplementationOnce(() => {
      throw new Error('sink down')
    })
    expect(() => emitProgress('phase.start', { phase: 'pack' })).not.toThrow()
    spy.mockRestore()
  })
})
