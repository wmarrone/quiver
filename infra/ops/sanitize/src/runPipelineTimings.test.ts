import { afterEach, describe, expect, it, vi } from 'vitest'
import * as log from './log.js'
import { PHASES, type Phase } from './measure/progress.js'
import { fixtureAudit, runWritableFixture } from './pipelineFixture.js'

const FINAL_TOTALS = ['clone', 'rotate_password', 'connect', 'probe'] as const

function finalLine(): Record<string, unknown> {
  const entry = fixtureAudit.find((item) => item.line.event === 'run.final')
  if (entry === undefined) throw new Error('no run.final line')
  return entry.line
}

function totals(): Record<string, { ms: number; rows: number }> {
  return finalLine().phase_totals as Record<string, { ms: number; rows: number }>
}

afterEach(() => vi.restoreAllMocks())

describe('run.final timings (QVR-256 slice 2, T4)', () => {
  it('stamps the clone-ready mark and the watermark on a full run and totals every phase reached', async () => {
    await runWritableFixture()
    const line = finalLine()
    expect(typeof line.clone_ready_at).toBe('string')
    expect(typeof line.writes_start_at).toBe('string')
    expect(Date.parse(line.writes_start_at as string)).toBeGreaterThanOrEqual(
      Date.parse(line.clone_ready_at as string),
    )
    expect(line.clone_ready_to_final_ms).toBeGreaterThanOrEqual(0)
    for (const phase of [
      ...FINAL_TOTALS,
      'schema',
      'preflight',
      'coverage',
      'json_walk',
      'scan',
      'delete_rows',
      'assign',
      'remap',
      'slug_remap',
      'column_writes',
      'json_writes',
      'secrets_null',
      'smoke',
      'pack',
    ]) {
      expect(totals()[phase], phase).toBeDefined()
    }
  })

  it('leaves all three marks null when the identity probe fails', async () => {
    await expect(runWritableFixture(undefined, 'some-other-server-1')).rejects.toBeDefined()
    const line = finalLine()
    expect(line.outcome).toBe('failed')
    expect(line.clone_ready_at).toBeNull()
    expect(line.writes_start_at).toBeNull()
    expect(line.clone_ready_to_final_ms).toBeNull()
    expect(totals().probe).toBeDefined()
    expect(totals().assign).toBeUndefined()
  })

  it('leaves only the watermark mark null when the run fails after the probe and before the first write', async () => {
    await expect(
      runWritableFixture(undefined, undefined, { extraMigration: true }),
    ).rejects.toBeDefined()
    const line = finalLine()
    expect(line.outcome).toBe('failed')
    expect(typeof line.clone_ready_at).toBe('string')
    expect(line.writes_start_at).toBeNull()
    expect(line.clone_ready_to_final_ms).toBeGreaterThanOrEqual(0)
    expect(totals().assign).toBeUndefined()
  })

  it('totals the phase that failed, and none after it', async () => {
    await expect(runWritableFixture(undefined, undefined, { failAfterUpdates: 0 })).rejects.toThrow(
      'killed',
    )
    const line = finalLine()
    expect(line.outcome).toBe('failed')
    expect(typeof line.writes_start_at).toBe('string')
    const reached = Object.keys(totals())
    expect(reached).toContain('assign')
    expect(reached).not.toContain('pack')
    expect(reached).not.toContain('smoke')
  })

  it('totals the phases reached on an aborted run', async () => {
    let handler: (() => void) | undefined
    let code: number | undefined
    // The workers see the stop and start no new page, so the run itself ends with that error.
    await expect(
      runWritableFixture(undefined, undefined, {
        onTerminate: (register) => {
          handler = register
          return () => undefined
        },
        exit: (value) => {
          code = value
        },
        onConnect: () => handler?.(),
      }),
    ).rejects.toThrow(/worker stopped/)
    await vi.waitFor(() => expect(code).toBe(143))
    const line = finalLine()
    expect(line.outcome).toBe('aborted')
    expect(totals().clone).toBeDefined()
    expect(totals().rotate_password).toBeDefined()
  })

  it('emits a start and an end line, with duration and rows, for every write phase', async () => {
    const spy = vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    await runWritableFixture()
    const lines = spy.mock.calls.map(
      (call) => (call[1] ?? {}) as { phase?: string; event?: string; ms?: number; rows?: number },
    )
    const phases: Phase[] = [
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
    ]
    for (const phase of phases) {
      expect(PHASES).toContain(phase)
      expect(
        lines.some((line) => line.phase === phase && line.event === 'phase.start'),
        `${phase} start`,
      ).toBe(true)
      const end = lines.find((line) => line.phase === phase && line.event === 'phase.end')
      expect(end, `${phase} end`).toBeDefined()
      expect(typeof end?.ms).toBe('number')
      expect(typeof end?.rows).toBe('number')
    }
  })
})
