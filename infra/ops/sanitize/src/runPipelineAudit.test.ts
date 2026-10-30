import { RestoreDBClusterToPointInTimeCommand } from '@aws-sdk/client-rds'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fixtureAudit, fixtureClients, runWritableFixture } from './pipelineFixture.js'

const runId = '20261028-abcd1234'

function events(): unknown[] {
  return fixtureAudit.map((entry) => entry.line.event)
}

afterEach(() => vi.restoreAllMocks())

describe('run audit lines in CloudWatch Logs (QVR-121 B2b, BH121-1/2)', () => {
  it('writes the start line before the clone call and the final line after a full run', async () => {
    await runWritableFixture()
    expect(events()).toEqual(['run.start', 'run.final'])
    expect(fixtureAudit.every((entry) => entry.stream === `run/${runId}`)).toBe(true)
    expect(fixtureAudit[0]?.line).toMatchObject({
      run_id: runId,
      stop_after: null,
      sanitizer_commit: 'b'.repeat(40),
    })
    expect(fixtureAudit[1]?.line).toMatchObject({
      outcome: 'success',
      smoke: 'pass',
      teardown: 'ok',
      pack_key: `packs/${runId}.sql.gz`,
    })
    expect(fixtureAudit[1]?.line.pack_sha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('still writes a final line when a failure comes after the clone step', async () => {
    await expect(
      runWritableFixture('row', undefined, undefined, { connectThrow: 'boom' }),
    ).rejects.toBe('boom')
    expect(events()).toEqual(['run.start', 'run.final'])
    expect(fixtureAudit[1]?.line).toMatchObject({
      outcome: 'failed',
      teardown: 'ok',
      pack_sha256: null,
      pack_key: null,
    })
  })

  it('does not start the clone when the start line cannot be written', async () => {
    await expect(
      runWritableFixture('row', undefined, undefined, { auditStartFail: true }),
    ).rejects.toMatchObject({ name: 'AccessDeniedException' })
    expect(fixtureClients.rds?.commandCalls(RestoreDBClusterToPointInTimeCommand)).toHaveLength(0)
    expect(events()).toEqual(['run.final'])
    expect(fixtureAudit[0]?.line).toMatchObject({ outcome: 'failed', teardown: 'none' })
  })

  it('reports a teardown failure in the final line', async () => {
    await expect(
      runWritableFixture('row', 'gate', undefined, { teardownFail: true }),
    ).rejects.toThrow(/clone teardown failed/)
    expect(fixtureAudit.at(-1)?.line).toMatchObject({
      event: 'run.final',
      outcome: 'success',
      stop_after: 'gate',
      teardown: 'failed',
    })
  })

  it('writes an aborted final line and exits 143 when the task is stopped', async () => {
    let handler: (() => void) | undefined
    let code: number | undefined
    await runWritableFixture('row', undefined, undefined, {
      onTerminate: (register) => {
        handler = register
        return () => undefined
      },
      exit: (value) => {
        code = value
      },
      onConnect: () => handler?.(),
    })
    await vi.waitFor(() => expect(code).toBe(143))
    expect(events()).toEqual(['run.start', 'run.final'])
    expect(fixtureAudit[1]?.line).toMatchObject({ outcome: 'aborted' })
  })

  it('listens for SIGTERM on the process by default and stops listening when the run ends', async () => {
    const added: Array<() => void> = []
    vi.spyOn(process, 'once').mockImplementation(((_event: string, listener: () => void) => {
      added.push(listener)
      return process
    }) as never)
    const removed = vi.spyOn(process, 'removeListener').mockReturnValue(process)
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    await runWritableFixture('row', 'gate')
    expect(added).toHaveLength(1)
    expect(removed).toHaveBeenCalledWith('SIGTERM', added[0])
    added[0]?.()
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(143))
  })
})
