import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrIngestAcquireLatch } from '../../../entities/CdrIngestAcquireLatch'
import { CdrOrgIngestLease, type CdrOrgIngestLeaseClass } from '../../../entities/CdrOrgIngestLease'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import {
  ATTENDED_LEASE_RENEW_MS,
  acquireOrgIngestLease,
  getApiIngestLeaseHolder,
  launchAttendedIngestWork,
  LostOrgIngestLeaseError,
  releaseAllLeasesForHolder,
  releaseOrgIngestLease,
  renewOrgIngestLease,
} from '../orgIngestLease'

type LeaseRow = {
  orgId: number
  holder: string
  class: CdrOrgIngestLeaseClass
  acquiredAt: Date
  expiresAt: Date
}

type RunningRow = { orgId: number; updatedAt: Date; sourceRef?: string }

function createLeaseDs(state: { leases: LeaseRow[]; running: RunningRow[] }) {
  const interrupted: number[] = []
  const latchRepo = {
    findOne: vi.fn().mockResolvedValue({ id: 1 }),
  }
  const leaseRepo = {
    findOne: vi.fn(async ({ where }: { where: { orgId: number } }) => {
      return state.leases.find((row) => row.orgId === where.orgId) ?? null
    }),
    find: vi.fn(async () => [...state.leases]),
    insert: vi.fn(async (row: LeaseRow) => {
      state.leases.push({ ...row })
    }),
    update: vi.fn(async (where: { orgId: number; holder?: string }, patch: Partial<LeaseRow>) => {
      const row = state.leases.find(
        (item) =>
          item.orgId === where.orgId && (where.holder == null || item.holder === where.holder),
      )
      if (row == null) return { affected: 0 }
      Object.assign(row, patch)
      return { affected: 1 }
    }),
    delete: vi.fn(async (where: { orgId?: number; holder: string }) => {
      const before = state.leases.length
      state.leases = state.leases.filter((row) => {
        if (where.orgId != null && row.orgId !== where.orgId) return true
        return row.holder !== where.holder
      })
      return { affected: before - state.leases.length }
    }),
  }
  const runRepo = {
    findOne: vi.fn(async ({ where }: { where: { orgId: number; status: string } }) => {
      const row = state.running.find((item) => item.orgId === where.orgId)
      return row == null
        ? null
        : {
            id: `run-${row.orgId}`,
            updatedAt: row.updatedAt,
            sourceRef: row.sourceRef ?? 'suno-scheduled-incremental',
          }
    }),
    update: vi.fn(async (where: { orgId: number; status: string }) => {
      if (where.status !== 'running') return { affected: 0 }
      const had = state.running.some((item) => item.orgId === where.orgId)
      if (had) {
        state.running = state.running.filter((item) => item.orgId !== where.orgId)
        interrupted.push(where.orgId)
      }
      return { affected: had ? 1 : 0 }
    }),
  }

  const getRepository = (entity: unknown) => {
    if (entity === CdrIngestAcquireLatch) return latchRepo
    if (entity === CdrOrgIngestLease) return leaseRepo
    if (entity === CdrIngestionRun) return runRepo
    throw new Error(`unexpected repo ${String(entity)}`)
  }

  const ds = {
    transaction: async (fn: (m: { getRepository: typeof getRepository }) => Promise<unknown>) =>
      fn({ getRepository }),
    getRepository,
  } as unknown as DataSource

  return { ds, leaseRepo, latchRepo, interrupted, leases: state.leases }
}

const caps = { maxConcurrent: 2, maxConcurrentHeavy: 1 }
const now = new Date('2026-08-30T18:00:00.000Z')

describe('acquireOrgIngestLease', () => {
  it('inserts a scheduled incremental lease', async () => {
    const { ds, leaseRepo } = createLeaseDs({ leases: [], running: [] })
    const result = await acquireOrgIngestLease(ds, {
      orgId: 1,
      holder: 'tick-1',
      class: 'incremental',
      countTowardCap: true,
      caps,
      now,
    })
    expect(result).toEqual({ ok: true, tookOverStale: false })
    expect(leaseRepo.insert).toHaveBeenCalled()
  })

  it('refuses an unexpired lease as already-running', async () => {
    const { ds } = createLeaseDs({
      leases: [
        {
          orgId: 1,
          holder: 'other',
          class: 'incremental',
          acquiredAt: new Date('2026-08-30T17:00:00.000Z'),
          expiresAt: new Date('2026-08-31T00:00:00.000Z'),
        },
      ],
      running: [],
    })
    const result = await acquireOrgIngestLease(ds, {
      orgId: 1,
      holder: 'tick-2',
      class: 'incremental',
      countTowardCap: true,
      caps,
      now,
    })
    expect(result).toEqual({ ok: false, reason: 'already-running' })
  })

  it('refuses a live running row when there is no lease (defense in depth)', async () => {
    const { ds } = createLeaseDs({
      leases: [],
      running: [{ orgId: 4, updatedAt: now }],
    })
    const result = await acquireOrgIngestLease(ds, {
      orgId: 4,
      holder: 'tick-1',
      class: 'incremental',
      countTowardCap: true,
      caps,
      now,
    })
    expect(result).toEqual({ ok: false, reason: 'already-running' })
  })

  it('interrupts a stale Suno run when the lease row is already gone', async () => {
    const { ds, interrupted } = createLeaseDs({
      leases: [],
      running: [
        {
          orgId: 4,
          updatedAt: new Date('2026-08-30T10:00:00.000Z'),
          sourceRef: 'suno-scheduled-incremental',
        },
      ],
    })
    const result = await acquireOrgIngestLease(ds, {
      orgId: 4,
      holder: 'tick-1',
      class: 'incremental',
      countTowardCap: true,
      caps,
      now,
    })
    expect(result).toEqual({ ok: true, tookOverStale: true })
    expect(interrupted).toEqual([4])
  })

  it('takes over an expired lease and interrupts only that org', async () => {
    const { ds, interrupted } = createLeaseDs({
      leases: [
        {
          orgId: 1,
          holder: 'dead',
          class: 'full',
          acquiredAt: new Date('2026-08-30T10:00:00.000Z'),
          expiresAt: new Date('2026-08-30T16:00:00.000Z'),
        },
        {
          orgId: 2,
          holder: 'live-b',
          class: 'incremental',
          acquiredAt: new Date('2026-08-30T17:00:00.000Z'),
          expiresAt: new Date('2026-08-31T00:00:00.000Z'),
        },
      ],
      running: [
        { orgId: 1, updatedAt: new Date('2026-08-30T11:00:00.000Z') },
        { orgId: 2, updatedAt: new Date('2026-08-30T17:59:00.000Z') },
      ],
    })
    const result = await acquireOrgIngestLease(ds, {
      orgId: 1,
      holder: 'tick-new',
      class: 'incremental',
      countTowardCap: true,
      caps,
      now,
    })
    expect(result).toEqual({ ok: true, tookOverStale: true })
    expect(interrupted).toEqual([1])
  })

  it('skips concurrency-cap when scheduled slots are full', async () => {
    const { ds } = createLeaseDs({
      leases: [
        {
          orgId: 1,
          holder: 'a',
          class: 'incremental',
          acquiredAt: now,
          expiresAt: new Date('2026-08-31T00:00:00.000Z'),
        },
      ],
      running: [],
    })
    const result = await acquireOrgIngestLease(ds, {
      orgId: 2,
      holder: 'tick-2',
      class: 'incremental',
      countTowardCap: true,
      caps: { maxConcurrent: 1, maxConcurrentHeavy: 1 },
      now,
    })
    expect(result).toEqual({ ok: false, reason: 'concurrency-cap' })
  })

  it('a live full does not block an incremental; a second full is heavy-cap', async () => {
    const { ds } = createLeaseDs({
      leases: [
        {
          orgId: 1,
          holder: 'full-a',
          class: 'full',
          acquiredAt: now,
          expiresAt: new Date('2026-08-31T00:00:00.000Z'),
        },
      ],
      running: [],
    })
    const secondFull = await acquireOrgIngestLease(ds, {
      orgId: 3,
      holder: 'tick-full',
      class: 'full',
      countTowardCap: true,
      caps,
      now,
    })
    expect(secondFull).toEqual({ ok: false, reason: 'heavy-cap' })

    const incremental = await acquireOrgIngestLease(ds, {
      orgId: 2,
      holder: 'tick-inc',
      class: 'incremental',
      countTowardCap: true,
      caps,
      now,
    })
    expect(incremental).toEqual({ ok: true, tookOverStale: false })
  })

  it('honors maxConcurrentHeavy greater than 1', async () => {
    const { ds } = createLeaseDs({
      leases: [
        {
          orgId: 1,
          holder: 'full-a',
          class: 'full',
          acquiredAt: now,
          expiresAt: new Date('2026-08-31T00:00:00.000Z'),
        },
      ],
      running: [],
    })
    const heavyCaps = { maxConcurrent: 3, maxConcurrentHeavy: 2 }
    const second = await acquireOrgIngestLease(ds, {
      orgId: 2,
      holder: 'tick-full-2',
      class: 'full',
      countTowardCap: true,
      caps: heavyCaps,
      now,
    })
    expect(second).toEqual({ ok: true, tookOverStale: false })

    const thirdFull = await acquireOrgIngestLease(ds, {
      orgId: 3,
      holder: 'tick-full-3',
      class: 'full',
      countTowardCap: true,
      caps: heavyCaps,
      now,
    })
    expect(thirdFull).toEqual({ ok: false, reason: 'heavy-cap' })

    const incremental = await acquireOrgIngestLease(ds, {
      orgId: 4,
      holder: 'tick-inc',
      class: 'incremental',
      countTowardCap: true,
      caps: heavyCaps,
      now,
    })
    expect(incremental).toEqual({ ok: true, tookOverStale: false })
  })

  it('does not take over an expired lease while that org still heartbeats', async () => {
    const { ds, interrupted } = createLeaseDs({
      leases: [
        {
          orgId: 1,
          holder: 'attended-old',
          class: 'attended',
          acquiredAt: new Date('2026-08-30T10:00:00.000Z'),
          expiresAt: new Date('2026-08-30T16:00:00.000Z'),
        },
      ],
      running: [{ orgId: 1, updatedAt: new Date('2026-08-30T17:59:00.000Z') }],
    })
    const result = await acquireOrgIngestLease(ds, {
      orgId: 1,
      holder: 'tick-new',
      class: 'incremental',
      countTowardCap: true,
      caps,
      now,
    })
    expect(result).toEqual({ ok: false, reason: 'already-running' })
    expect(interrupted).toEqual([])
  })

  it('fails closed when the acquire latch row is missing', async () => {
    const { ds, latchRepo } = createLeaseDs({ leases: [], running: [] })
    latchRepo.findOne.mockResolvedValue(null)
    await expect(
      acquireOrgIngestLease(ds, {
        orgId: 1,
        holder: 'tick-1',
        class: 'incremental',
        countTowardCap: true,
        caps,
        now,
      }),
    ).rejects.toThrow(/cdr_ingest_acquire_latch/)
  })

  it('attended leases do not occupy a scheduled cap slot', async () => {
    const { ds } = createLeaseDs({
      leases: [
        {
          orgId: 1,
          holder: 'api-9',
          class: 'attended',
          acquiredAt: now,
          expiresAt: new Date('2026-08-31T00:00:00.000Z'),
        },
      ],
      running: [],
    })
    const blocked = await acquireOrgIngestLease(ds, {
      orgId: 1,
      holder: 'tick-1',
      class: 'incremental',
      countTowardCap: true,
      caps: { maxConcurrent: 1, maxConcurrentHeavy: 1 },
      now,
    })
    expect(blocked).toEqual({ ok: false, reason: 'already-running' })

    const other = await acquireOrgIngestLease(ds, {
      orgId: 2,
      holder: 'tick-1',
      class: 'incremental',
      countTowardCap: true,
      caps: { maxConcurrent: 1, maxConcurrentHeavy: 1 },
      now,
    })
    expect(other).toEqual({ ok: true, tookOverStale: false })
  })

  it('treats an attended lease as enough to defer background work on that org', async () => {
    const { ds } = createLeaseDs({
      leases: [
        {
          orgId: 1,
          holder: 'api-9',
          class: 'attended',
          acquiredAt: now,
          expiresAt: new Date('2026-08-31T00:00:00.000Z'),
        },
      ],
      running: [],
    })
    const result = await acquireOrgIngestLease(ds, {
      orgId: 1,
      holder: 'work-queue',
      class: 'background',
      countTowardCap: false,
      caps,
      backgroundCap: 1,
      now,
    })
    expect(result).toEqual({ ok: false, reason: 'already-running' })
  })

  it('caps background leases without counting them toward the Suno heavy cap', async () => {
    const { ds } = createLeaseDs({
      leases: [
        {
          orgId: 1,
          holder: 'work-1',
          class: 'background',
          acquiredAt: now,
          expiresAt: new Date('2026-08-31T00:00:00.000Z'),
        },
      ],
      running: [],
    })
    const blocked = await acquireOrgIngestLease(ds, {
      orgId: 2,
      holder: 'work-2',
      class: 'background',
      countTowardCap: false,
      caps,
      backgroundCap: 1,
      now,
    })
    expect(blocked).toEqual({ ok: false, reason: 'background-cap' })

    const incremental = await acquireOrgIngestLease(ds, {
      orgId: 3,
      holder: 'tick-1',
      class: 'incremental',
      countTowardCap: true,
      caps: { maxConcurrent: 1, maxConcurrentHeavy: 1 },
      now,
    })
    expect(incremental).toEqual({ ok: true, tookOverStale: false })
  })
})

describe('renewOrgIngestLease', () => {
  it('throws LostOrgIngestLeaseError when this holder no longer owns the row', async () => {
    const { ds } = createLeaseDs({ leases: [], running: [] })
    await expect(renewOrgIngestLease(ds, 1, 'tick-old', { now })).rejects.toBeInstanceOf(
      LostOrgIngestLeaseError,
    )
  })

  it('extends expiresAt for the current holder', async () => {
    const { ds, leaseRepo } = createLeaseDs({
      leases: [
        {
          orgId: 1,
          holder: 'tick-1',
          class: 'incremental',
          acquiredAt: now,
          expiresAt: now,
        },
      ],
      running: [],
    })
    await renewOrgIngestLease(ds, 1, 'tick-1', { now, leaseMs: 6 * 60 * 60 * 1000 })
    expect(leaseRepo.update).toHaveBeenCalledWith(
      { orgId: 1, holder: 'tick-1' },
      { expiresAt: new Date('2026-08-31T00:00:00.000Z') },
    )
  })
})

describe('releaseOrgIngestLease', () => {
  it('deletes only this org and holder', async () => {
    const { ds, leaseRepo } = createLeaseDs({
      leases: [
        {
          orgId: 1,
          holder: 'tick-x',
          class: 'incremental',
          acquiredAt: now,
          expiresAt: now,
        },
      ],
      running: [],
    })
    await releaseOrgIngestLease(ds, 1, 'tick-x')
    expect(leaseRepo.delete).toHaveBeenCalledWith({ orgId: 1, holder: 'tick-x' })
  })

  it('releaseAllLeasesForHolder deletes every row for the holder', async () => {
    const { ds, leaseRepo } = createLeaseDs({ leases: [], running: [] })
    await releaseAllLeasesForHolder(ds, 'api-12')
    expect(leaseRepo.delete).toHaveBeenCalledWith({ holder: 'api-12' })
  })
})

describe('getApiIngestLeaseHolder', () => {
  it('is stable for the process and is not pid-only', () => {
    const a = getApiIngestLeaseHolder()
    const b = getApiIngestLeaseHolder()
    expect(a).toBe(b)
    expect(a).not.toBe(`api-${process.pid}`)
    expect(a.startsWith(`api-${process.pid}-`)).toBe(true)
  })
})

describe('launchAttendedIngestWork', () => {
  it('renews the lease on the harvest heartbeat cadence while work runs', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout'] })
    try {
      const { ds, leaseRepo } = createLeaseDs({ leases: [], running: [] })
      let releaseWork!: () => void
      const gate = new Promise<void>((resolve) => {
        releaseWork = resolve
      })
      const pending = launchAttendedIngestWork({
        dataSource: ds,
        orgId: 1,
        createRun: async () => ({ id: '9', orgId: 1, sourceRef: 'suno-full-resync' }),
        awaitCompletion: true,
        work: async (_run, lease) => {
          await lease.renew()
          await gate
        },
        onUnhandledError: () => {},
      })
      await vi.waitFor(() => expect(leaseRepo.insert).toHaveBeenCalled())
      const renewsBeforeInterval = leaseRepo.update.mock.calls.length
      await vi.advanceTimersByTimeAsync(ATTENDED_LEASE_RENEW_MS)
      expect(leaseRepo.update.mock.calls.length).toBeGreaterThan(renewsBeforeInterval)
      releaseWork()
      await pending
      expect(leaseRepo.delete).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('lost-lease abort stops work at the next throwIfAborted and does not keep writing', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout'] })
    try {
      const { ds, leaseRepo, leases } = createLeaseDs({
        leases: [],
        running: [],
      })
      let writes = 0
      let continueLoop!: () => void
      const pending = launchAttendedIngestWork({
        dataSource: ds,
        orgId: 1,
        createRun: async () => ({ id: '9', orgId: 1, sourceRef: 'suno-line-items-csv' }),
        awaitCompletion: true,
        work: async (_run, lease) => {
          for (;;) {
            lease.throwIfAborted()
            writes++
            await new Promise<void>((resolve) => {
              continueLoop = resolve
            })
          }
        },
        onUnhandledError: () => {},
      })
      await vi.waitFor(() => expect(leaseRepo.insert).toHaveBeenCalled())
      await vi.waitFor(() => expect(writes).toBe(1))
      leases[0]!.holder = 'other-holder'

      await vi.advanceTimersByTimeAsync(ATTENDED_LEASE_RENEW_MS)
      continueLoop()
      await expect(pending).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
      expect(writes).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
