import type { DataSource } from 'typeorm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CdrVisitWindowTickLease } from '../../../../entities/CdrVisitWindowTickLease'
import {
  acquireVisitWindowTickLease,
  releaseVisitWindowTickLease,
  renewVisitWindowTickLease,
  startTickLeaseGuard,
  VISIT_WINDOW_TICK_LEASE_ID,
} from '../tickLease'

function makeTickLeaseDs(initial: { holder: string; expiresAt: Date } | null) {
  let row =
    initial != null ? { id: VISIT_WINDOW_TICK_LEASE_ID, acquiredAt: new Date(0), ...initial } : null
  const renewCalls: Date[] = []
  let released = false

  const repo = {
    findOne: vi.fn(async () => row),
    save: vi.fn(async (next: typeof row) => {
      row = next
      return row
    }),
  }

  const updateBuilder = {
    update: vi.fn().mockReturnThis(),
    set: vi.fn((patch: { holder?: string; expiresAt: Date }) => {
      if (patch.holder === '') {
        released = true
        if (row != null) {
          row.holder = ''
          row.expiresAt = patch.expiresAt
        }
      } else {
        renewCalls.push(patch.expiresAt)
        if (row != null) row.expiresAt = patch.expiresAt
      }
      return updateBuilder
    }),
    where: vi.fn().mockReturnThis(),
    execute: vi.fn(async () => ({ affected: row != null ? 1 : 0 })),
  }

  const ds = {
    transaction: vi.fn(async (fn: (m: unknown) => Promise<unknown>) =>
      fn({
        getRepository: (entity: unknown) => {
          expect(entity).toBe(CdrVisitWindowTickLease)
          return repo
        },
      }),
    ),
    createQueryBuilder: vi.fn(() => updateBuilder),
  } as unknown as DataSource

  return { ds, getRow: () => row, renewCalls, isReleased: () => released }
}

describe('visitWindow/tickLease (QVR-247-AC28 a, RD247P-9)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('throws when id=1 seed row is missing', async () => {
    const { ds } = makeTickLeaseDs(null)
    await expect(
      acquireVisitWindowTickLease(ds, 'cdr-visit-window-a', new Date('2026-09-15T15:00:00.000Z')),
    ).rejects.toThrow(/cdr_visit_window_tick_lease id=1 is missing/i)
  })

  it('rejects acquisition while lease is unexpired and acquires once expired, then renews and releases', async () => {
    const t0 = new Date('2026-09-15T15:00:00.000Z')
    const { ds, getRow, isReleased } = makeTickLeaseDs({
      holder: 'other-holder',
      expiresAt: new Date(t0.getTime() + 60_000),
    })

    await expect(acquireVisitWindowTickLease(ds, 'holder-1', t0)).resolves.toBe(false)
    expect(getRow()?.holder).toBe('other-holder')

    const t1 = new Date(t0.getTime() + 60_000)
    await expect(acquireVisitWindowTickLease(ds, 'holder-1', t1, 300_000)).resolves.toBe(true)
    expect(getRow()?.holder).toBe('holder-1')
    expect(getRow()?.expiresAt.getTime()).toBe(t1.getTime() + 300_000)

    const t2 = new Date(t1.getTime() + 30_000)
    await expect(renewVisitWindowTickLease(ds, 'holder-1', t2, 300_000)).resolves.toBe(true)
    expect(getRow()?.expiresAt.getTime()).toBe(t2.getTime() + 300_000)

    await releaseVisitWindowTickLease(ds, 'holder-1')
    expect(isReleased()).toBe(true)
    expect(getRow()?.expiresAt.getTime()).toBe(0)
  })

  it('RD247P-9: renews every 30s until budget+30s grace (270s), stops renewing at 270s, and invokes onHardExit at 285s', async () => {
    vi.useFakeTimers()
    const startMs = new Date('2026-09-15T15:00:00.000Z').getTime()
    vi.setSystemTime(startMs)
    const { ds, renewCalls } = makeTickLeaseDs({
      holder: 'holder-1',
      expiresAt: new Date(startMs + 300_000),
    })
    const onHardExit = vi.fn()

    const guard = startTickLeaseGuard({
      dataSource: ds,
      holder: 'holder-1',
      startedAtMs: startMs,
      nowFn: () => new Date(),
      onHardExit,
    })

    // Advance 240s -> 8 renewals at 30, 60, 90, 120, 150, 180, 210, 240
    await vi.advanceTimersByTimeAsync(240_000)
    expect(renewCalls).toHaveLength(8)
    expect(onHardExit).not.toHaveBeenCalled()

    // Advance to 270s (cap = 240s + 30s): renewal timer hits cap and stops renewing
    await vi.advanceTimersByTimeAsync(30_000)
    expect(renewCalls).toHaveLength(8)
    expect(onHardExit).not.toHaveBeenCalled()

    // Advance to 285s (watchdog = 240s + 45s): onHardExit fires, still no further renewal
    await vi.advanceTimersByTimeAsync(15_000)
    expect(renewCalls).toHaveLength(8)
    expect(onHardExit).toHaveBeenCalledTimes(1)

    guard.stop()
  })

  it('RD247P-9: stop() cancels renewals and prevents onHardExit on normal tick completion', async () => {
    vi.useFakeTimers()
    const startMs = new Date('2026-09-15T15:00:00.000Z').getTime()
    vi.setSystemTime(startMs)
    const { ds, renewCalls } = makeTickLeaseDs({
      holder: 'holder-1',
      expiresAt: new Date(startMs + 300_000),
    })
    const onHardExit = vi.fn()

    const guard = startTickLeaseGuard({
      dataSource: ds,
      holder: 'holder-1',
      startedAtMs: startMs,
      nowFn: () => new Date(),
      onHardExit,
    })

    await vi.advanceTimersByTimeAsync(60_000)
    expect(renewCalls).toHaveLength(2)
    guard.stop()

    await vi.advanceTimersByTimeAsync(300_000)
    expect(renewCalls).toHaveLength(2)
    expect(onHardExit).not.toHaveBeenCalled()
  })

  it('logs renewal errors without crashing and works when onHardExit is omitted', async () => {
    vi.useFakeTimers()
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const startMs = new Date('2026-09-15T15:00:00.000Z').getTime()
    vi.setSystemTime(startMs)
    const failingDs = {
      createQueryBuilder: () => ({
        update: vi.fn().mockReturnThis(),
        set: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        execute: vi.fn().mockRejectedValue(new Error('renew failed')),
      }),
    } as unknown as DataSource

    const guard = startTickLeaseGuard({
      dataSource: failingDs,
      holder: 'holder-err',
      startedAtMs: startMs,
      nowFn: () => new Date(),
    })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(errSpy).toHaveBeenCalledWith(
      expect.stringContaining('tick-lease-renew-error'),
      expect.any(Error),
    )
    guard.stop()
    errSpy.mockRestore()
  })
})
