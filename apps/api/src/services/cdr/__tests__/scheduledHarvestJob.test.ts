import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { CdrScheduledHarvestLock } from '../../../entities/CdrScheduledHarvestLock'
import { Org } from '../../../entities/Org'
import { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import {
  releaseScheduledHarvestLock,
  runScheduledHarvestTick,
  SCHEDULED_FAILURE_PAUSE_THRESHOLD,
  SCHEDULED_HARVEST_LOCK_ID,
  tryAcquireScheduledHarvestLock,
} from '../scheduledHarvestJob'
import { SCHEDULED_INCREMENTAL_SOURCE_REF } from '../staleIngestRuns'
import { OrgIngestBusyError } from '../ingestRunRegistry'
import type { CdrHarvestService } from '../CdrHarvestService'
import type { PlatformSettingsService } from '../../platformSettings/PlatformSettingsService'

function mockLockRepo(row: CdrScheduledHarvestLock | null) {
  return {
    findOne: vi.fn().mockResolvedValue(row),
    insert: vi.fn().mockResolvedValue(undefined),
    update: vi.fn().mockResolvedValue({ affected: 1 }),
    delete: vi.fn().mockResolvedValue({ affected: 1 }),
  }
}

describe('tryAcquireScheduledHarvestLock', () => {
  it('acquires when no row exists', async () => {
    const lockRepo = mockLockRepo(null)
    const ds = {
      transaction: async (
        fn: (m: { getRepository: (e: unknown) => unknown }) => Promise<unknown>,
      ) => fn({ getRepository: () => lockRepo }),
    } as unknown as DataSource

    const result = await tryAcquireScheduledHarvestLock(ds, {
      holder: 'tick-1',
      now: new Date('2026-08-23T18:00:00.000Z'),
    })
    expect(result).toEqual({ acquired: true, tookOverStale: false })
    expect(lockRepo.insert).toHaveBeenCalled()
  })

  it('refuses when an unexpired lease is held (overlapping tick harvests nothing)', async () => {
    const now = new Date('2026-08-23T18:00:00.000Z')
    const lockRepo = mockLockRepo({
      id: SCHEDULED_HARVEST_LOCK_ID,
      holder: 'other',
      acquiredAt: new Date('2026-08-23T17:00:00.000Z'),
      expiresAt: new Date('2026-08-24T00:00:00.000Z'),
    } as CdrScheduledHarvestLock)
    const ds = {
      transaction: async (
        fn: (m: { getRepository: (e: unknown) => unknown }) => Promise<unknown>,
      ) => fn({ getRepository: () => lockRepo }),
    } as unknown as DataSource

    const result = await tryAcquireScheduledHarvestLock(ds, { holder: 'tick-2', now })
    expect(result).toEqual({ acquired: false, tookOverStale: false })
    expect(lockRepo.update).not.toHaveBeenCalled()
  })

  it('takes over a stale lock', async () => {
    const now = new Date('2026-08-23T18:00:00.000Z')
    const lockRepo = mockLockRepo({
      id: SCHEDULED_HARVEST_LOCK_ID,
      holder: 'dead',
      acquiredAt: new Date('2026-08-23T10:00:00.000Z'),
      expiresAt: new Date('2026-08-23T16:00:00.000Z'),
    } as CdrScheduledHarvestLock)
    const ds = {
      transaction: async (
        fn: (m: { getRepository: (e: unknown) => unknown }) => Promise<unknown>,
      ) => fn({ getRepository: () => lockRepo }),
    } as unknown as DataSource

    const result = await tryAcquireScheduledHarvestLock(ds, { holder: 'tick-3', now })
    expect(result).toEqual({ acquired: true, tookOverStale: true })
    expect(lockRepo.update).toHaveBeenCalledWith(
      { id: SCHEDULED_HARVEST_LOCK_ID },
      expect.objectContaining({ holder: 'tick-3' }),
    )
  })
})

describe('runScheduledHarvestTick', () => {
  const now = new Date('2026-08-23T18:00:00.000Z')

  function buildTickDs(opts: {
    lockExpiresAt: Date | null
    connections: Array<Partial<Omit<OrgEhrConnection, 'org'>> & { org: Partial<Org> }>
    runBySlug?: Partial<CdrIngestionRun>
  }) {
    const lockRow =
      opts.lockExpiresAt == null
        ? null
        : ({
            id: SCHEDULED_HARVEST_LOCK_ID,
            holder: 'prev',
            acquiredAt: new Date(opts.lockExpiresAt.getTime() - 3_600_000),
            expiresAt: opts.lockExpiresAt,
          } as CdrScheduledHarvestLock)

    const lockRepo = mockLockRepo(lockRow)
    const connUpdate = vi.fn().mockResolvedValue({ affected: 1 })
    const connections = opts.connections.map((c) => {
      const org = Object.assign(new Org(), {
        id: c.org.id ?? 1,
        slug: c.org.slug ?? 'practice',
        ehrSystem: c.org.ehrSystem ?? 1,
        ehrPracticeId: c.org.ehrPracticeId ?? 'p1',
      })
      return Object.assign(new OrgEhrConnection(), {
        id: 10,
        orgId: org.id,
        autoSyncEnabled: true,
        autoSyncIntervalMinutes: null,
        lastScheduledSuccessAt: null,
        lastScheduledFinishedAt: null,
        scheduledFailureStreak: 0,
        autoSyncPausedAt: null,
        autoSyncPauseReason: null,
        lastTestStatus: 'success',
        ...c,
        org,
      })
    })

    const qb = {
      innerJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue(connections),
    }

    const runUpdate = vi.fn().mockResolvedValue({ affected: 0 })
    const runFindOne = vi
      .fn()
      .mockResolvedValue(
        opts.runBySlug ?? { status: 'succeeded', recordsSeen: 1, recordsWritten: 1 },
      )

    const ds = {
      transaction: async (
        fn: (m: { getRepository: (e: unknown) => unknown }) => Promise<unknown>,
      ) => fn({ getRepository: () => lockRepo }),
      getRepository: (entity: unknown) => {
        if (entity === CdrScheduledHarvestLock) return lockRepo
        if (entity === OrgEhrConnection) {
          return {
            createQueryBuilder: () => qb,
            update: connUpdate,
          }
        }
        if (entity === CdrIngestionRun) {
          return {
            update: runUpdate,
            findOne: runFindOne,
            count: vi.fn().mockResolvedValue(0),
          }
        }
        throw new Error(`unexpected repo ${String(entity)}`)
      },
    } as unknown as DataSource

    return { ds, lockRepo, connUpdate, runUpdate, connections }
  }

  it('exits without harvesting when lock is held', async () => {
    const { ds, connUpdate } = buildTickDs({
      lockExpiresAt: new Date('2026-08-24T00:00:00.000Z'),
      connections: [{ org: { id: 1, slug: 'a' } }],
    })
    const harvest = { runHarvest: vi.fn() } as unknown as CdrHarvestService
    const result = await runScheduledHarvestTick(
      {
        dataSource: ds,
        encryptedFields: {} as never,
        platformSettings: {
          getAutoSyncIntervalMinutes: async () => 240,
        } as PlatformSettingsService,
        createHarvestService: () => harvest,
        now: () => now,
        holderId: 'tick-busy',
      },
      {},
    )
    expect(result.lockAcquired).toBe(false)
    expect(result.results).toEqual([])
    expect(harvest.runHarvest).not.toHaveBeenCalled()
    expect(connUpdate).not.toHaveBeenCalled()
  })

  it('takes over a stale lock and interrupts leftover scheduled running rows only', async () => {
    const { ds, runUpdate } = buildTickDs({
      lockExpiresAt: new Date('2026-08-23T16:00:00.000Z'),
      connections: [],
    })
    runUpdate.mockResolvedValue({ affected: 1 })

    const result = await runScheduledHarvestTick(
      {
        dataSource: ds,
        encryptedFields: {} as never,
        platformSettings: {
          getAutoSyncIntervalMinutes: async () => 240,
        } as PlatformSettingsService,
        createHarvestService: () => ({ runHarvest: vi.fn() }) as unknown as CdrHarvestService,
        now: () => now,
        holderId: 'tick-stale',
      },
      {},
    )
    expect(result.lockAcquired).toBe(true)
    expect(runUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'running',
        sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
      }),
      expect.objectContaining({ status: 'interrupted' }),
    )
  })

  it('dry-run lists due orgs and writes nothing: no lock, no sweeper, no harvest', async () => {
    const { ds, lockRepo, runUpdate, connUpdate } = buildTickDs({
      // A stale lease a real tick would take over — a dry run must leave it alone.
      lockExpiresAt: new Date('2026-08-23T16:00:00.000Z'),
      connections: [{ org: { id: 7, slug: 'due-org' } }],
    })
    const harvest = { runHarvest: vi.fn() } as unknown as CdrHarvestService

    const result = await runScheduledHarvestTick(
      {
        dataSource: ds,
        encryptedFields: {} as never,
        platformSettings: {
          getAutoSyncIntervalMinutes: async () => 240,
        } as PlatformSettingsService,
        createHarvestService: () => harvest,
        now: () => now,
        holderId: 'tick-dry',
      },
      { dryRun: true },
    )

    expect(result.results).toEqual([
      { orgId: 7, orgSlug: 'due-org', status: 'skipped', skipReason: 'dry-run' },
    ])
    expect(harvest.runHarvest).not.toHaveBeenCalled()
    expect(lockRepo.insert).not.toHaveBeenCalled()
    expect(lockRepo.update).not.toHaveBeenCalled()
    expect(lockRepo.delete).not.toHaveBeenCalled()
    expect(runUpdate).not.toHaveBeenCalled()
    expect(connUpdate).not.toHaveBeenCalled()
  })

  it('awaits incremental harvest and advances lastScheduledSuccessAt on success', async () => {
    const { ds, connUpdate, connections } = buildTickDs({
      lockExpiresAt: null,
      connections: [{ org: { id: 5, slug: 'due-org' } }],
      runBySlug: { status: 'succeeded', slug: 'run-1', recordsSeen: 2, recordsWritten: 2 },
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-1' }),
    } as unknown as CdrHarvestService

    const result = await runScheduledHarvestTick(
      {
        dataSource: ds,
        encryptedFields: {} as never,
        platformSettings: {
          getAutoSyncIntervalMinutes: async () => 240,
        } as PlatformSettingsService,
        createHarvestService: () => harvest,
        now: () => now,
        holderId: 'tick-ok',
      },
      {},
    )

    expect(harvest.runHarvest).toHaveBeenCalledWith(5, null, {
      mode: 'incremental',
      sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
      awaitCompletion: true,
    })
    expect(result.results[0]?.status).toBe('succeeded')
    expect(connections[0]!.lastScheduledSuccessAt).toEqual(now)
    expect(connections[0]!.scheduledFailureStreak).toBe(0)

    // Only the scheduled-clock columns are written. Writing the whole connection row
    // here would revert the `harvest_state` watermark the awaited harvest just advanced.
    expect(connUpdate).toHaveBeenCalledTimes(1)
    const [id, patch] = connUpdate.mock.calls[0] as [number, Record<string, unknown>]
    expect(id).toBe(connections[0]!.id)
    expect(Object.keys(patch).sort()).toEqual([
      'autoSyncPauseReason',
      'autoSyncPausedAt',
      'lastScheduledFinishedAt',
      'lastScheduledSuccessAt',
      'scheduledFailureStreak',
    ])
  })

  it('failed scheduled run stays due (no lastScheduledSuccessAt) and pauses after 3 failures', async () => {
    const { ds, connections } = buildTickDs({
      lockExpiresAt: null,
      connections: [
        {
          org: { id: 5, slug: 'fail-org' },
          scheduledFailureStreak: SCHEDULED_FAILURE_PAUSE_THRESHOLD - 1,
          lastScheduledSuccessAt: null,
        },
      ],
      runBySlug: { status: 'failed', slug: 'run-f' },
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-f' }),
    } as unknown as CdrHarvestService

    await runScheduledHarvestTick(
      {
        dataSource: ds,
        encryptedFields: {} as never,
        platformSettings: {
          getAutoSyncIntervalMinutes: async () => 240,
        } as PlatformSettingsService,
        createHarvestService: () => harvest,
        now: () => now,
        holderId: 'tick-fail',
      },
      {},
    )

    expect(connections[0]!.lastScheduledSuccessAt).toBeNull()
    expect(connections[0]!.scheduledFailureStreak).toBe(SCHEDULED_FAILURE_PAUSE_THRESHOLD)
    expect(connections[0]!.autoSyncPausedAt).toEqual(now)
    expect(connections[0]!.autoSyncPauseReason).toBe('consecutive_failures')
  })

  it('skips org when harvest reports already-running mutex', async () => {
    const { ds, connUpdate } = buildTickDs({
      lockExpiresAt: null,
      connections: [{ org: { id: 5, slug: 'busy-org' } }],
    })
    const harvest = {
      runHarvest: vi.fn().mockRejectedValue(new OrgIngestBusyError(5)),
    } as unknown as CdrHarvestService

    const result = await runScheduledHarvestTick(
      {
        dataSource: ds,
        encryptedFields: {} as never,
        platformSettings: {
          getAutoSyncIntervalMinutes: async () => 240,
        } as PlatformSettingsService,
        createHarvestService: () => harvest,
        now: () => now,
        holderId: 'tick-mutex',
      },
      {},
    )
    expect(result.results[0]).toMatchObject({ status: 'skipped', skipReason: 'already-running' })
    // A busy org keeps its due clock: no streak bump, no pause.
    expect(connUpdate).not.toHaveBeenCalled()
  })

  it('releaseScheduledHarvestLock deletes only this holder', async () => {
    const lockRepo = mockLockRepo(null)
    const ds = {
      getRepository: () => lockRepo,
    } as unknown as DataSource
    await releaseScheduledHarvestLock(ds, 'tick-x')
    expect(lockRepo.delete).toHaveBeenCalledWith({
      id: SCHEDULED_HARVEST_LOCK_ID,
      holder: 'tick-x',
    })
  })
})
