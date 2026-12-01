import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { CdrIngestionRun } from '../../../../entities/CdrIngestionRun'
import { OrgEhrConnection } from '../../../../entities/OrgEhrConnection'
import { PlatformJobRun } from '../../../../entities/PlatformJobRun'
import { chicagoTodayOpenUtc } from '../../sunoFeed/chicagoWeekdayHours'
import {
  countRecentConsecutiveTimeBudgetTicks,
  findAlreadyCaughtUpOrgIds,
  findLastVisitWindowStartedAtByOrg,
  findScheduledActiveOrgIds,
  recordVisitWindowAuthFailure,
  sortVisitWindowCandidates,
  type SortableVisitWindowCandidate,
} from '../schedulingRules'

function mockQbDataSource(rawRows: unknown[], entityRows: unknown[] = []) {
  const wheres: Array<{ sql: string; params?: Record<string, unknown> }> = []
  const qb = {
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    where: vi.fn((sql: string, params?: Record<string, unknown>) => {
      wheres.push({ sql, params })
      return qb
    }),
    andWhere: vi.fn((sql: string, params?: Record<string, unknown>) => {
      wheres.push({ sql, params })
      return qb
    }),
    groupBy: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    getRawMany: vi.fn(async () => rawRows),
    getMany: vi.fn(async () => entityRows),
  }
  const ds = {
    getRepository: vi.fn(() => ({ createQueryBuilder: () => qb })),
  } as unknown as DataSource
  return { ds, wheres, qb }
}

describe('visitWindow/schedulingRules', () => {
  describe('findScheduledActiveOrgIds (QVR-247-AC19)', () => {
    it('flags live running scheduled runs and runs started within 5 min; ignores stale running (>6h) and older finished runs', async () => {
      // Tue 2026-09-15 10:10 CDT = 15:10Z
      const now = new Date('2026-09-15T15:10:00.000Z')
      const { ds, wheres } = mockQbDataSource([
        // Org 1: live running scheduled run started 20 min ago, fresh heartbeat 1 min ago -> active
        {
          orgId: 1,
          status: 'running',
          startedAt: new Date('2026-09-15T14:50:00.000Z'),
          updatedAt: new Date('2026-09-15T15:09:00.000Z'),
        },
        // Org 2: stale running scheduled run (updated 7 hours ago) -> NOT active
        {
          orgId: 2,
          status: 'running',
          startedAt: new Date('2026-09-15T08:00:00.000Z'),
          updatedAt: new Date('2026-09-15T08:00:00.000Z'),
        },
        // Org 3: finished scheduled run started 4 min ago -> active
        {
          orgId: 3,
          status: 'succeeded',
          startedAt: new Date('2026-09-15T15:06:00.000Z'),
          updatedAt: new Date('2026-09-15T15:07:00.000Z'),
        },
        // Org 4: finished scheduled run started 10 min ago (10:00 CT at 10:10 CT) -> NOT active
        {
          orgId: 4,
          status: 'succeeded',
          startedAt: new Date('2026-09-15T15:00:00.000Z'),
          updatedAt: new Date('2026-09-15T15:01:00.000Z'),
        },
      ])

      const active = await findScheduledActiveOrgIds(ds, [1, 2, 3, 4], now)
      expect([...active].sort()).toEqual([1, 3])
      const allSql = wheres.map((w) => w.sql).join(' ')
      expect(allSql).not.toMatch(/\bNOW\s*\(/i)
      expect(wheres[2]?.params?.cutoff).toEqual(new Date('2026-09-15T15:05:00.000Z'))
    })

    it('returns empty set without querying when orgIds is empty', async () => {
      const getRepository = vi.fn()
      const active = await findScheduledActiveOrgIds(
        { getRepository } as unknown as DataSource,
        [],
        new Date('2026-09-15T15:10:00.000Z'),
      )
      expect(active.size).toBe(0)
      expect(getRepository).not.toHaveBeenCalled()
    })
  })

  describe('findAlreadyCaughtUpOrgIds & findLastVisitWindowStartedAtByOrg (QVR-247-AC8)', () => {
    it('queries CdrIngestionRun since chicagoTodayOpenUtc with bound parameter', async () => {
      const now = new Date('2026-09-15T11:05:00.000Z') // Tue 06:05 CDT
      const { ds, wheres } = mockQbDataSource([{ orgId: '7' }, { orgId: 12 }])
      const caught = await findAlreadyCaughtUpOrgIds(ds, [7, 12, 15], now)
      expect([...caught]).toEqual([7, 12])
      expect(wheres[2]?.params?.todayOpenUtc).toEqual(chicagoTodayOpenUtc(now))
      expect(ds.getRepository).toHaveBeenCalledWith(CdrIngestionRun)
    })

    it('returns empty set/map when orgIds is empty', async () => {
      const getRepository = vi.fn()
      const ds = { getRepository } as unknown as DataSource
      expect((await findAlreadyCaughtUpOrgIds(ds, [], new Date())).size).toBe(0)
      expect((await findLastVisitWindowStartedAtByOrg(ds, [])).size).toBe(0)
      expect(getRepository).not.toHaveBeenCalled()
    })

    it('maps MAX(started_at) per org for visit-window runs', async () => {
      const { ds } = mockQbDataSource([
        { orgId: '3', lastStartedAt: '2026-09-15T14:55:00.000Z' },
        { orgId: 4, lastStartedAt: null },
      ])
      const map = await findLastVisitWindowStartedAtByOrg(ds, [3, 4])
      expect(map.get(3)?.toISOString()).toBe('2026-09-15T14:55:00.000Z')
      expect(map.has(4)).toBe(false)
    })
  })

  describe('sortVisitWindowCandidates (QVR-247-AC8, AC28 e)', () => {
    it('orders Tier 2 before catch-up, Tier 2 oldest-refreshed (null first), catch-up earliest today visit before fallback', () => {
      const candidates: SortableVisitWindowCandidate[] = [
        {
          orgId: 50,
          trigger: 'catch_up',
          lastVisitWindowStartedAtMs: null,
          earliestTodayVisitMs: null,
          earliestOpenTier1VisitMs: 1_000,
        },
        {
          orgId: 40,
          trigger: 'catch_up',
          lastVisitWindowStartedAtMs: null,
          earliestTodayVisitMs: 20_000,
          earliestOpenTier1VisitMs: 5_000,
        },
        {
          orgId: 30,
          trigger: 'catch_up',
          lastVisitWindowStartedAtMs: null,
          earliestTodayVisitMs: 10_000,
          earliestOpenTier1VisitMs: 10_000,
        },
        {
          orgId: 20,
          trigger: 'tier2',
          lastVisitWindowStartedAtMs: 500,
          earliestTodayVisitMs: null,
          earliestOpenTier1VisitMs: null,
        },
        {
          orgId: 10,
          trigger: 'tier2',
          lastVisitWindowStartedAtMs: 100,
          earliestTodayVisitMs: null,
          earliestOpenTier1VisitMs: null,
        },
        {
          orgId: 15,
          trigger: 'tier2',
          lastVisitWindowStartedAtMs: null,
          earliestTodayVisitMs: null,
          earliestOpenTier1VisitMs: null,
        },
        {
          orgId: 5,
          trigger: 'tier2',
          lastVisitWindowStartedAtMs: null,
          earliestTodayVisitMs: null,
          earliestOpenTier1VisitMs: null,
        },
      ]

      const sorted = sortVisitWindowCandidates(candidates)
      expect(sorted.map((c) => c.orgId)).toEqual([5, 15, 10, 20, 30, 40, 50])

      // Tie-breaker on catch-up orgId when earliestTodayVisitMs matches
      const tied = sortVisitWindowCandidates([
        {
          orgId: 99,
          trigger: 'catch_up',
          lastVisitWindowStartedAtMs: null,
          earliestTodayVisitMs: 10_000,
          earliestOpenTier1VisitMs: 10_000,
        },
        {
          orgId: 12,
          trigger: 'catch_up',
          lastVisitWindowStartedAtMs: null,
          earliestTodayVisitMs: 10_000,
          earliestOpenTier1VisitMs: 10_000,
        },
      ])
      expect(tied.map((c) => c.orgId)).toEqual([12, 99])
    })
  })

  describe('recordVisitWindowAuthFailure (QVR-247-AC29 c, BH247P-3)', () => {
    it('increments scheduledFailureStreak column-scoped and pauses on the 3rd strike without touching lastScheduledSuccessAt', async () => {
      const now = new Date('2026-09-15T15:00:00.000Z')
      let row = { id: 9, scheduledFailureStreak: 0 }
      const update = vi.fn(async (_id: number, patch: Record<string, unknown>) => {
        row = { ...row, ...(patch as typeof row) }
      })
      const repo = {
        findOne: vi.fn(async () => row),
        update,
      }
      const ds = {
        transaction: vi.fn(async (fn: (m: unknown) => Promise<unknown>) =>
          fn({
            getRepository: (entity: unknown) => {
              expect(entity).toBe(OrgEhrConnection)
              return repo
            },
          }),
        ),
      } as unknown as DataSource

      const s1 = await recordVisitWindowAuthFailure(ds, 9, now)
      expect(s1).toEqual({ scheduledFailureStreak: 1, paused: false })
      expect(update).toHaveBeenLastCalledWith(9, { scheduledFailureStreak: 1 })

      const s2 = await recordVisitWindowAuthFailure(ds, 9, now)
      expect(s2).toEqual({ scheduledFailureStreak: 2, paused: false })
      expect(update).toHaveBeenLastCalledWith(9, { scheduledFailureStreak: 2 })

      const s3 = await recordVisitWindowAuthFailure(ds, 9, now)
      expect(s3).toEqual({ scheduledFailureStreak: 3, paused: true })
      expect(update).toHaveBeenLastCalledWith(9, {
        scheduledFailureStreak: 3,
        autoSyncPausedAt: now,
        autoSyncPauseReason: 'consecutive_failures',
      })
      for (const [, patch] of update.mock.calls) {
        expect(patch).not.toHaveProperty('lastScheduledSuccessAt')
        expect(patch).not.toHaveProperty('lastScheduledFinishedAt')
        expect(patch).not.toHaveProperty('harvestState')
      }
    })

    it('returns 0 / false when the connection row no longer exists', async () => {
      const ds = {
        transaction: vi.fn(async (fn: (m: unknown) => Promise<unknown>) =>
          fn({ getRepository: () => ({ findOne: vi.fn(async () => null), update: vi.fn() }) }),
        ),
      } as unknown as DataSource
      await expect(recordVisitWindowAuthFailure(ds, 999, new Date())).resolves.toEqual({
        scheduledFailureStreak: 0,
        paused: false,
      })
    })
  })

  describe('countRecentConsecutiveTimeBudgetTicks (BH247P-2)', () => {
    it('returns 0 when current tick had zero time-budget skips without querying', async () => {
      const getRepository = vi.fn()
      await expect(
        countRecentConsecutiveTimeBudgetTicks({ getRepository } as unknown as DataSource, 0),
      ).resolves.toBe(0)
      expect(getRepository).not.toHaveBeenCalled()
    })

    it('counts consecutive prior ticks with timeBudgetSkips > 0 and stops at a zero-skip tick', async () => {
      const { ds: ds3 } = mockQbDataSource(
        [],
        [
          { counts: { timeBudgetSkips: 2 } },
          { counts: { timeBudgetSkips: 1 } },
        ] as unknown as PlatformJobRun[],
      )
      await expect(countRecentConsecutiveTimeBudgetTicks(ds3, 1)).resolves.toBe(3)
      expect(ds3.getRepository).toHaveBeenCalledWith(PlatformJobRun)

      const { ds: dsBreak } = mockQbDataSource(
        [],
        [
          { counts: { timeBudgetSkips: 0 } },
          { counts: { timeBudgetSkips: 2 } },
        ] as unknown as PlatformJobRun[],
      )
      await expect(countRecentConsecutiveTimeBudgetTicks(dsBreak, 3)).resolves.toBe(1)
    })
  })
})
