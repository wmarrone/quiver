import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { DataSource } from 'typeorm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CdrOrgIngestLease } from '../../../entities/CdrOrgIngestLease'
import { CdrVisitWindowTickLease } from '../../../entities/CdrVisitWindowTickLease'
import { releaseAllLeasesForHolder } from '../../../services/cdr/orgIngestLease'
import {
  releaseVisitWindowTickLease,
  startTickLeaseGuard,
} from '../../../services/cdr/visitWindow/tickLease'
import {
  createVisitWindowHardExitHandler,
  HARVEST_SHUTDOWN_ERROR_LOG_LINE,
  runBestEffortLeaseRelease,
  WATCHDOG_FAILURE_LOG_LINE,
  WATCHDOG_RELEASE_TIMEOUT_MS,
} from '../watchdogExit'

const REPO_ROOT = path.resolve(__dirname, '../../../../../..')

describe('visit-window hard-exit watchdog & best-effort release (Bob 2 / RD247C1-2 / RD247C2-1)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('logs the paging failure line, awaits best-effort lock release, and exits 1 without a shutdown error on clean release', async () => {
    const events: string[] = []
    const exit = vi.fn((code: number) => {
      events.push(`exit:${code}`)
    })
    const logError = vi.fn((msg: string) => {
      events.push(`log:${msg}`)
    })

    const handler = createVisitWindowHardExitHandler({
      release: async () => {
        events.push('release:start')
        await Promise.resolve()
        events.push('release:done')
      },
      exit,
      logError,
    })

    await handler()
    expect(events).toEqual([
      `log:${WATCHDOG_FAILURE_LOG_LINE}`,
      'release:start',
      'release:done',
      'exit:1',
    ])
    expect(logError).not.toHaveBeenCalledWith(HARVEST_SHUTDOWN_ERROR_LOG_LINE, expect.anything())
    expect(exit).toHaveBeenCalledTimes(1)
  })

  it('logs [cdr-harvest] Shutdown error and exits 1 after the 5s timeout if release hangs (e.g. hung database)', async () => {
    vi.useFakeTimers()
    const exit = vi.fn()
    const logError = vi.fn()

    const handler = createVisitWindowHardExitHandler({
      release: () => new Promise<void>(() => undefined),
      exit,
      logError,
      timeoutMs: WATCHDOG_RELEASE_TIMEOUT_MS,
    })

    const done = handler()
    expect(logError).toHaveBeenCalledWith(WATCHDOG_FAILURE_LOG_LINE)
    expect(exit).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(WATCHDOG_RELEASE_TIMEOUT_MS - 1)
    expect(exit).not.toHaveBeenCalled()
    expect(logError).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    await done
    expect(logError).toHaveBeenCalledWith(
      HARVEST_SHUTDOWN_ERROR_LOG_LINE,
      expect.objectContaining({
        message: expect.stringContaining(`${WATCHDOG_RELEASE_TIMEOUT_MS}ms`),
      }),
    )
    expect(exit).toHaveBeenCalledWith(1)
  })

  it('logs [cdr-harvest] Shutdown error and still exits 1 when release rejects', async () => {
    const exit = vi.fn()
    const logError = vi.fn()
    const dbErr = new Error('connection lost')

    const handler = createVisitWindowHardExitHandler({
      release: async () => {
        throw dbErr
      },
      exit,
      logError,
    })

    await handler()
    expect(logError).toHaveBeenCalledWith(WATCHDOG_FAILURE_LOG_LINE)
    expect(logError).toHaveBeenCalledWith(HARVEST_SHUTDOWN_ERROR_LOG_LINE, dbErr)
    expect(exit).toHaveBeenCalledWith(1)
  })

  it('runBestEffortLeaseRelease runs sibling releases and close even when one step rejects, then surfaces the error to callers', async () => {
    const firstErr = new Error('practice lease delete failed')
    const tickReleased = vi.fn(async () => undefined)
    const closed = vi.fn(async () => undefined)

    await expect(
      runBestEffortLeaseRelease(
        [
          async () => {
            throw firstErr
          },
          tickReleased,
        ],
        closed,
      ),
    ).rejects.toBe(firstErr)

    expect(tickReleased).toHaveBeenCalledTimes(1)
    expect(closed).toHaveBeenCalledTimes(1)

    // Multiple failures surface as an AggregateError after running every step + close
    const secondErr = new Error('tick lease update failed')
    const closeErr = new Error('destroy failed')
    await expect(
      runBestEffortLeaseRelease(
        [
          async () => {
            throw firstErr
          },
          async () => {
            throw secondErr
          },
        ],
        async () => {
          throw closeErr
        },
      ),
    ).rejects.toMatchObject({
      name: 'AggregateError',
      errors: [firstErr, secondErr, closeErr],
    })
  })

  it('is idempotent when triggered more than once', async () => {
    const release = vi.fn().mockResolvedValue(undefined)
    const exit = vi.fn()
    const logError = vi.fn()
    const handler = createVisitWindowHardExitHandler({ release, exit, logError })

    await handler()
    await handler()
    expect(release).toHaveBeenCalledTimes(1)
    expect(exit).toHaveBeenCalledTimes(1)
  })

  it('integrates with startTickLeaseGuard to release tick lock and held practice leases at 285s before exiting 1', async () => {
    vi.useFakeTimers()
    const startMs = new Date('2026-12-01T15:00:00.000Z').getTime()
    vi.setSystemTime(startMs)

    const tickReleased = vi.fn()
    const orgLeasesDeleted = vi.fn()

    const ds = {
      getRepository: vi.fn((entity: unknown) => {
        if (entity === CdrOrgIngestLease) {
          return {
            delete: vi.fn(async (criteria: { holder?: string }) => {
              orgLeasesDeleted(criteria)
              return { affected: 1 }
            }),
          }
        }
        throw new Error(`Unexpected repo ${String(entity)}`)
      }),
      createQueryBuilder: vi.fn(() => {
        let target: unknown = null
        let isReleasePatch = false
        const qb = {
          update: vi.fn((entity: unknown) => {
            target = entity
            return qb
          }),
          set: vi.fn((patch: { holder?: string }) => {
            isReleasePatch = patch.holder === ''
            return qb
          }),
          where: vi.fn().mockReturnThis(),
          execute: vi.fn(async () => {
            if (target === CdrVisitWindowTickLease && isReleasePatch) {
              tickReleased()
            }
            return { affected: 1 }
          }),
        }
        return qb
      }),
    } as unknown as DataSource

    const holder = 'cdr-visit-window-test-holder'
    const exit = vi.fn()
    const logError = vi.fn()

    const handleHardExit = createVisitWindowHardExitHandler({
      release: async () => {
        await runBestEffortLeaseRelease([
          () => releaseAllLeasesForHolder(ds, holder),
          () => releaseVisitWindowTickLease(ds, holder),
        ])
      },
      exit,
      logError,
    })

    const guard = startTickLeaseGuard({
      dataSource: ds,
      holder,
      startedAtMs: startMs,
      nowFn: () => new Date(),
      onHardExit: () => {
        void handleHardExit()
      },
    })

    await vi.advanceTimersByTimeAsync(285_000)
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(1)
    })

    expect(logError).toHaveBeenCalledWith(WATCHDOG_FAILURE_LOG_LINE)
    expect(tickReleased).toHaveBeenCalledTimes(1)
    expect(orgLeasesDeleted).toHaveBeenCalledWith({ holder })
    guard.stop()
  })

  it('wires runBestEffortLeaseRelease, HARVEST_SHUTDOWN_ERROR_LOG_LINE, and createVisitWindowHardExitHandler in run.ts', () => {
    const runSrc = readFileSync(
      path.join(REPO_ROOT, 'apps/api/src/jobs/cdr-harvest/run.ts'),
      'utf8',
    )
    expect(runSrc).toContain('createVisitWindowHardExitHandler')
    expect(runSrc).toContain('runBestEffortLeaseRelease')
    expect(runSrc).toContain('HARVEST_SHUTDOWN_ERROR_LOG_LINE')
    expect(runSrc).toContain('await releaseHeldLeasesAndClose()')
    expect(runSrc).toContain('void handleHardExit()')
  })
})
