import type { DataSource } from 'typeorm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SunoAuthError } from '../../../../cdr/adapters/suno/SunoClient'
import { AuditLog } from '../../../../entities/AuditLog'
import { CdrIngestionRun } from '../../../../entities/CdrIngestionRun'
import type { Org } from '../../../../entities/Org'
import type { OrgEhrConnection } from '../../../../entities/OrgEhrConnection'
import { PlatformJobRun } from '../../../../entities/PlatformJobRun'
import type { CdrHarvestService } from '../../CdrHarvestService'
import { HarvestBudgetAbortedError } from '../../harvestAbortOutcome'
import { OrgIngestBusyError } from '../../ingestRunRegistry'
import { LostOrgIngestLeaseError } from '../../orgIngestLease'
import { runWithJobHeartbeat } from '../../../jobs/jobHeartbeat'

vi.mock('../../staleIngestRuns', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    interruptStaleRunningIngests: vi.fn().mockResolvedValue(0),
  }
})

vi.mock('../../eligibleAutoSyncConnections', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    listAutoSyncEligibleConnections: vi.fn(),
    auditScheduledHarvestTickStart: vi.fn().mockResolvedValue(undefined),
    auditScheduledHarvestOrgTerminals: vi.fn().mockResolvedValue(undefined),
  }
})

vi.mock('../../billingRemapGate', () => ({
  orgNeedsBillingRemapFullLease: vi.fn().mockResolvedValue(false),
}))

vi.mock('../../sunoFeed/feedCandidates', () => ({
  hasInProgressFeedImport: vi.fn().mockResolvedValue(false),
}))

vi.mock('../../orgIngestLease', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    acquireOrgIngestLease: vi.fn(),
    renewOrgIngestLease: vi.fn().mockResolvedValue(undefined),
    releaseOrgIngestLease: vi.fn().mockResolvedValue(undefined),
  }
})

vi.mock('../../scheduledHarvestPriority', () => ({
  isScheduledPriorityActive: vi.fn().mockResolvedValue(false),
}))

vi.mock('../tickLease', () => ({
  acquireVisitWindowTickLease: vi.fn().mockResolvedValue(true),
  releaseVisitWindowTickLease: vi.fn().mockResolvedValue(undefined),
  startTickLeaseGuard: vi.fn(() => ({ stop: vi.fn() })),
}))

vi.mock('../rosterQuery', () => ({
  loadVisitWindowRoster: vi.fn(),
}))

vi.mock('../schedulingRules', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    findScheduledActiveOrgIds: vi.fn().mockResolvedValue(new Set<number>()),
    findAlreadyCaughtUpOrgIds: vi.fn().mockResolvedValue(new Set<number>()),
    findLastVisitWindowStartedAtByOrg: vi.fn().mockResolvedValue(new Map<number, Date>()),
    recordVisitWindowAuthFailure: vi
      .fn()
      .mockResolvedValue({ scheduledFailureStreak: 1, paused: false }),
    countRecentConsecutiveTimeBudgetTicks: vi.fn().mockResolvedValue(0),
  }
})

import { orgNeedsBillingRemapFullLease } from '../../billingRemapGate'
import {
  auditScheduledHarvestOrgTerminals,
  auditScheduledHarvestTickStart,
  listAutoSyncEligibleConnections,
  type EligibleAutoSyncConnection,
} from '../../eligibleAutoSyncConnections'
import {
  acquireOrgIngestLease,
  releaseOrgIngestLease,
  renewOrgIngestLease,
} from '../../orgIngestLease'
import { isScheduledPriorityActive } from '../../scheduledHarvestPriority'
import { hasInProgressFeedImport } from '../../sunoFeed/feedCandidates'
import { loadVisitWindowRoster } from '../rosterQuery'
import {
  countRecentConsecutiveTimeBudgetTicks,
  findAlreadyCaughtUpOrgIds,
  findLastVisitWindowStartedAtByOrg,
  findScheduledActiveOrgIds,
  recordVisitWindowAuthFailure,
} from '../schedulingRules'
import { acquireVisitWindowTickLease, releaseVisitWindowTickLease } from '../tickLease'
import { runVisitWindowPullForOrg } from '../visitWindowOrgPull'
import {
  buildVisitWindowHeartbeatReturn,
  runVisitWindowRefreshTick,
} from '../visitWindowRefreshJob'

function makeOrgConn(
  id: number,
  slug: string,
  overrides: Partial<OrgEhrConnection> = {},
): EligibleAutoSyncConnection {
  return {
    org: {
      id,
      slug,
      name: `Org ${slug}`,
      type: 2,
      ehrSystem: 1,
      ehrPracticeId: `p-${id}`,
      deactivatedAt: null,
    } as Org,
    connection: {
      id: id * 10,
      orgId: id,
      autoSyncEnabled: true,
      autoSyncPausedAt: null,
      autoSyncPauseReason: null,
      retestRequired: false,
      pendingFileImportAt: null,
      pendingFullResyncAt: null,
      billingIdsRemappedAt: new Date('2026-09-01T00:00:00.000Z'),
      scheduledFailureStreak: 0,
      lastScheduledSuccessAt: new Date('2026-09-15T10:00:00.000Z'),
      lastScheduledFinishedAt: new Date('2026-09-15T10:01:00.000Z'),
      ...overrides,
    } as OrgEhrConnection,
  }
}

function makeMockDataSource(runRows: Map<string, Partial<CdrIngestionRun>> = new Map()) {
  const jobRuns = new Map<string, Record<string, unknown>>()
  let jobSeq = 0

  const getRepository = (entity: unknown) => {
    if (entity === CdrIngestionRun) {
      return {
        findOne: vi.fn(async ({ where }: { where: { slug: string } }) => {
          return runRows.get(where.slug) ?? null
        }),
      }
    }
    if (entity === PlatformJobRun) {
      return {
        create: vi.fn((data: Record<string, unknown>) => ({ ...data })),
        save: vi.fn(async (row: Record<string, unknown>) => {
          jobSeq++
          const id = `job-${jobSeq}`
          const saved = { id, ...row }
          jobRuns.set(id, saved)
          return saved
        }),
        update: vi.fn(async (id: string, patch: Record<string, unknown>) => {
          const existing = jobRuns.get(id)
          if (existing != null) jobRuns.set(id, { ...existing, ...patch })
          return { affected: 1 }
        }),
      }
    }
    if (entity === AuditLog) {
      return { insert: vi.fn().mockResolvedValue(undefined) }
    }
    throw new Error(`unexpected repo ${String(entity)}`)
  }

  return {
    ds: { getRepository } as unknown as DataSource,
    jobRuns,
  }
}

function makePlatformSettings(opts: { enabled?: boolean; maxConcurrent?: number } = {}) {
  return {
    getVisitWindowRefreshEnabled: vi.fn().mockResolvedValue(opts.enabled ?? true),
    getScheduledHarvestCaps: vi.fn().mockResolvedValue({
      maxConcurrent: opts.maxConcurrent ?? 2,
      maxConcurrentHeavy: 1,
    }),
  } as never
}

describe('visitWindowRefreshJob + visitWindowOrgPull + heartbeat (QVR-247-AC1..31, Bob 2, RD247P-2..4, BH247P-2, FLO247P-10)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(acquireVisitWindowTickLease).mockResolvedValue(true)
    vi.mocked(isScheduledPriorityActive).mockResolvedValue(false)
    vi.mocked(orgNeedsBillingRemapFullLease).mockResolvedValue(false)
    vi.mocked(hasInProgressFeedImport).mockResolvedValue(false)
    vi.mocked(findScheduledActiveOrgIds).mockResolvedValue(new Set())
    vi.mocked(findAlreadyCaughtUpOrgIds).mockResolvedValue(new Set())
    vi.mocked(findLastVisitWindowStartedAtByOrg).mockResolvedValue(new Map())
    vi.mocked(countRecentConsecutiveTimeBudgetTicks).mockResolvedValue(0)
    vi.mocked(acquireOrgIngestLease).mockResolvedValue({ ok: true, tookOverStale: false })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('AC-30: kill switch off returns enabled=0 with zero lock acquires, zero Suno calls, zero audits, and heartbeat ok', async () => {
    const { ds, jobRuns } = makeMockDataSource()
    const runHarvest = vi.fn()

    await runWithJobHeartbeat(
      ds,
      'cdr_visit_window',
      async () => {
        const res = await runVisitWindowRefreshTick({
          dataSource: ds,
          encryptedFields: {} as never,
          platformSettings: makePlatformSettings({ enabled: false }),
          createHarvestService: () => ({ runHarvest }) as unknown as CdrHarvestService,
          now: () => new Date('2026-09-15T15:00:00.000Z'),
        })
        expect(res.enabled).toBe(false)
        expect(res.counts.enabled).toBe(0)
        return buildVisitWindowHeartbeatReturn(res)
      },
      { now: () => new Date('2026-09-15T15:00:00.000Z') },
    )

    expect(acquireVisitWindowTickLease).not.toHaveBeenCalled()
    expect(runHarvest).not.toHaveBeenCalled()
    expect(auditScheduledHarvestTickStart).not.toHaveBeenCalled()
    expect([...jobRuns.values()][0]).toMatchObject({
      jobKey: 'cdr_visit_window',
      outcome: 'ok',
      counts: expect.objectContaining({ enabled: 0 }),
    })
  })

  it('AC-28 a: single-tick lock busy exits cleanly with singleFlightBusy=1, zero Suno calls, zero audits, and heartbeat ok', async () => {
    vi.mocked(acquireVisitWindowTickLease).mockResolvedValue(false)
    const { ds, jobRuns } = makeMockDataSource()
    const runHarvest = vi.fn()

    await runWithJobHeartbeat(
      ds,
      'cdr_visit_window',
      async () => {
        const res = await runVisitWindowRefreshTick({
          dataSource: ds,
          encryptedFields: {} as never,
          platformSettings: makePlatformSettings(),
          createHarvestService: () => ({ runHarvest }) as unknown as CdrHarvestService,
          now: () => new Date('2026-09-15T15:00:00.000Z'),
        })
        expect(res.singleFlightBusy).toBe(true)
        expect(res.counts.singleFlightBusy).toBe(1)
        return buildVisitWindowHeartbeatReturn(res)
      },
      { now: () => new Date('2026-09-15T15:00:00.000Z') },
    )

    expect(listAutoSyncEligibleConnections).not.toHaveBeenCalled()
    expect(runHarvest).not.toHaveBeenCalled()
    expect(auditScheduledHarvestTickStart).not.toHaveBeenCalled()
    expect([...jobRuns.values()][0]).toMatchObject({ outcome: 'ok' })
  })

  it('AC-04 / AC-26: zero open windows (e.g. Saturday idle practice) does fast exit with 0 Suno calls, 0 tick_start audits, and releases tick lock', async () => {
    const satMorning = new Date('2026-09-19T12:00:00.000Z') // Sat 07:00 CDT
    const c1 = makeOrgConn(1, 'idle-sat')
    vi.mocked(listAutoSyncEligibleConnections).mockResolvedValue([c1])
    vi.mocked(loadVisitWindowRoster).mockResolvedValue(new Map())
    const { ds } = makeMockDataSource()
    const runHarvest = vi.fn()

    const res = await runVisitWindowRefreshTick({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: makePlatformSettings(),
      createHarvestService: () => ({ runHarvest }) as unknown as CdrHarvestService,
      now: () => satMorning,
    })

    expect(res.due).toBe(0)
    expect(res.counts.orgsRun).toBe(0)
    expect(res.holder).toMatch(/^cdr-visit-window-[0-9a-f-]{36}$/)
    expect(runHarvest).not.toHaveBeenCalled()
    expect(auditScheduledHarvestTickStart).not.toHaveBeenCalled()
    expect(releaseVisitWindowTickLease).toHaveBeenCalledWith(ds, res.holder)
  })

  it('AC-02 / AC-03 / AC-05 / AC-08 / AC-19 / AC-21: weekday 06:00 CT catch-up, Tier 2 precedence, fair ordering, and pre-skips', async () => {
    // Tue 2026-09-15 06:05 CDT = 11:05Z (catch-up window open)
    const now = new Date('2026-09-15T11:05:00.000Z')
    const orgTier2Oldest = makeOrgConn(1, 't2-oldest')
    const orgTier2Recent = makeOrgConn(2, 't2-recent')
    const orgCatchUpEarly = makeOrgConn(3, 'cu-early')
    const orgCatchUpLate = makeOrgConn(4, 'cu-late')
    const orgCaughtUp = makeOrgConn(5, 'cu-done')
    const orgPending = makeOrgConn(6, 'pending', { pendingFileImportAt: now })
    const orgFullLease = makeOrgConn(7, 'full-lease')
    const orgSchedActive = makeOrgConn(8, 'sched-active')

    vi.mocked(listAutoSyncEligibleConnections).mockResolvedValue([
      orgCatchUpLate,
      orgTier2Recent,
      orgCatchUpEarly,
      orgTier2Oldest,
      orgCaughtUp,
      orgPending,
      orgFullLease,
      orgSchedActive,
    ])
    vi.mocked(loadVisitWindowRoster).mockResolvedValue(
      new Map([
        [
          1,
          [
            {
              orgId: 1,
              scheduledAt: new Date('2026-09-15T12:30:00.000Z'),
              scheduledEndAt: null,
              defaultDurationSeconds: null,
            },
          ],
        ],
        [
          2,
          [
            {
              orgId: 2,
              scheduledAt: new Date('2026-09-15T12:30:00.000Z'),
              scheduledEndAt: null,
              defaultDurationSeconds: null,
            },
          ],
        ],
        [
          3,
          [
            {
              orgId: 3,
              scheduledAt: new Date('2026-09-15T14:00:00.000Z'),
              scheduledEndAt: null,
              defaultDurationSeconds: null,
            },
          ],
        ],
        [
          4,
          [
            {
              orgId: 4,
              scheduledAt: new Date('2026-09-15T18:00:00.000Z'),
              scheduledEndAt: null,
              defaultDurationSeconds: null,
            },
          ],
        ],
        [
          5,
          [
            {
              orgId: 5,
              scheduledAt: new Date('2026-09-15T15:00:00.000Z'),
              scheduledEndAt: null,
              defaultDurationSeconds: null,
            },
          ],
        ],
        [
          6,
          [
            {
              orgId: 6,
              scheduledAt: new Date('2026-09-15T12:30:00.000Z'),
              scheduledEndAt: null,
              defaultDurationSeconds: null,
            },
          ],
        ],
        [
          7,
          [
            {
              orgId: 7,
              scheduledAt: new Date('2026-09-15T12:30:00.000Z'),
              scheduledEndAt: null,
              defaultDurationSeconds: null,
            },
          ],
        ],
        [
          8,
          [
            {
              orgId: 8,
              scheduledAt: new Date('2026-09-15T12:30:00.000Z'),
              scheduledEndAt: null,
              defaultDurationSeconds: null,
            },
          ],
        ],
      ]),
    )
    vi.mocked(orgNeedsBillingRemapFullLease).mockImplementation(async (_ds, arg) => arg.orgId === 7)
    vi.mocked(findScheduledActiveOrgIds).mockResolvedValue(new Set([8]))
    vi.mocked(findAlreadyCaughtUpOrgIds).mockResolvedValue(new Set([5]))
    vi.mocked(findLastVisitWindowStartedAtByOrg).mockResolvedValue(
      new Map([
        [1, new Date('2026-09-15T10:00:00.000Z')],
        [2, new Date('2026-09-15T11:00:00.000Z')],
      ]),
    )

    const runRows = new Map<string, Partial<CdrIngestionRun>>()
    const order: Array<{ orgId: number; sourceRef: string }> = []
    const runHarvest = vi.fn(async (orgId: number, _actor: null, opts: { sourceRef: string }) => {
      order.push({ orgId, sourceRef: opts.sourceRef })
      const slug = `run-${orgId}`
      runRows.set(slug, { slug, status: 'succeeded', recordsSeen: 5, recordsWritten: 2 })
      return { runSlug: slug }
    })

    const { ds } = makeMockDataSource(runRows)
    const res = await runVisitWindowRefreshTick({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: makePlatformSettings({ maxConcurrent: 1 }),
      createHarvestService: () => ({ runHarvest }) as unknown as CdrHarvestService,
      now: () => now,
      holderId: 'cdr-visit-window-order-test',
    })

    // Exact priority order: Tier 2 oldest (1), Tier 2 recent (2), Catch-up earliest today (3), Catch-up later today (4)
    expect(order).toEqual([
      { orgId: 1, sourceRef: 'suno-visit-window-tier2' },
      { orgId: 2, sourceRef: 'suno-visit-window-tier2' },
      { orgId: 3, sourceRef: 'suno-visit-window-catch-up' },
      { orgId: 4, sourceRef: 'suno-visit-window-catch-up' },
    ])
    expect(res.counts).toMatchObject({
      due: 8,
      orgsRun: 4,
      orgsSucceeded: 4,
      orgsFailed: 0,
      orgsSkipped: 4,
    })

    const skippedMap = new Map(
      res.results.filter((r) => r.status === 'skipped').map((r) => [r.orgSlug, r.skipReason]),
    )
    expect(skippedMap.get('pending')).toBe('pending-import')
    expect(skippedMap.get('full-lease')).toBe('full-lease-needed')
    expect(skippedMap.get('sched-active')).toBe('scheduled-active')
    expect(skippedMap.get('cu-done')).toBe('already-caught-up')
    expect(auditScheduledHarvestTickStart).toHaveBeenCalledWith(
      ds,
      'cdr-visit-window-order-test',
      8,
      { mode: 'visit_window' },
    )
    expect(auditScheduledHarvestOrgTerminals).toHaveBeenCalled()
  })

  it('AC-23 / AC-28 d,e: caps peak concurrency at maxConcurrent (cap 1 and cap 2) across 14 practices', async () => {
    const now = new Date('2026-09-15T15:00:00.000Z')
    const orgs = Array.from({ length: 14 }, (_, i) => makeOrgConn(i + 1, `org-${i + 1}`))
    vi.mocked(listAutoSyncEligibleConnections).mockResolvedValue(orgs)
    vi.mocked(loadVisitWindowRoster).mockResolvedValue(
      new Map(
        orgs.map((o) => [
          o.org.id,
          [
            {
              orgId: o.org.id,
              scheduledAt: new Date('2026-09-15T15:30:00.000Z'),
              scheduledEndAt: null,
              defaultDurationSeconds: null,
            },
          ],
        ]),
      ),
    )

    for (const cap of [1, 2]) {
      let inFlight = 0
      let peak = 0
      const runRows = new Map<string, Partial<CdrIngestionRun>>()
      const runHarvest = vi.fn(async (orgId: number) => {
        inFlight++
        peak = Math.max(peak, inFlight)
        await new Promise((r) => setTimeout(r, 2))
        inFlight--
        const slug = `cap-${cap}-${orgId}`
        runRows.set(slug, { slug, status: 'succeeded', recordsSeen: 1, recordsWritten: 1 })
        return { runSlug: slug }
      })
      const { ds } = makeMockDataSource(runRows)
      const res = await runVisitWindowRefreshTick({
        dataSource: ds,
        encryptedFields: {} as never,
        platformSettings: makePlatformSettings({ maxConcurrent: cap }),
        createHarvestService: () => ({ runHarvest }) as unknown as CdrHarvestService,
        now: () => now,
      })
      expect(peak).toBe(cap)
      expect(res.counts.orgsSucceeded).toBe(14)
      expect(releaseOrgIngestLease).toHaveBeenCalledTimes(14 * cap) // accumulated across loop: 14 + 14
    }
  })

  it('handles worker skips (scheduled-priority, already-running, concurrency-cap, time-budget) and logs repeated-time-budget-cutoff at >=3 ticks (BH247P-2)', async () => {
    const startMs = new Date('2026-09-15T15:00:00.000Z').getTime()
    let currentMs = startMs
    const orgs = [1, 2, 3, 4].map((id) => makeOrgConn(id, `w-${id}`))
    vi.mocked(listAutoSyncEligibleConnections).mockResolvedValue(orgs)
    vi.mocked(loadVisitWindowRoster).mockResolvedValue(
      new Map(
        orgs.map((o) => [
          o.org.id,
          [
            {
              orgId: o.org.id,
              scheduledAt: new Date('2026-09-15T15:30:00.000Z'),
              scheduledEndAt: null,
              defaultDurationSeconds: null,
            },
          ],
        ]),
      ),
    )

    vi.mocked(isScheduledPriorityActive)
      .mockResolvedValueOnce(true) // org 1 -> scheduled-priority
      .mockResolvedValue(false)
    vi.mocked(acquireOrgIngestLease)
      .mockResolvedValueOnce({ ok: false, reason: 'already-running' }) // org 2
      .mockImplementationOnce(async () => {
        // org 3 returns concurrency-cap, then clock passes reserve threshold before org 4
        currentMs = startMs + 230_000
        return { ok: false, reason: 'concurrency-cap' }
      })
    vi.mocked(countRecentConsecutiveTimeBudgetTicks).mockResolvedValue(3)

    const { ds } = makeMockDataSource()
    const res = await runVisitWindowRefreshTick({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: makePlatformSettings({ maxConcurrent: 1 }),
      createHarvestService: () => ({ runHarvest: vi.fn() }) as unknown as CdrHarvestService,
      now: () => new Date(currentMs),
      budgetMs: 240_000,
    })

    expect(res.results.map((r) => [r.orgSlug, r.skipReason])).toEqual([
      ['w-1', 'scheduled-priority'],
      ['w-2', 'already-running'],
      ['w-3', 'concurrency-cap'],
      ['w-4', 'time-budget'],
    ])
    expect(res.counts.timeBudgetSkips).toBe(1)
    expect(buildVisitWindowHeartbeatReturn(res).outcome).toBe('ok')
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining('[cdr-visit-window] repeated-time-budget-cutoff consecutiveTicks=3'),
    )
  })

  it('RD247P-2..4: heartbeat records partial (visit_window_org_failed) on per-org failure and failed on tick-level throw', async () => {
    const now = new Date('2026-09-15T15:00:00.000Z')
    const c1 = makeOrgConn(1, 'failing-org')
    vi.mocked(listAutoSyncEligibleConnections).mockResolvedValue([c1])
    vi.mocked(loadVisitWindowRoster).mockResolvedValue(
      new Map([
        [1, [{ orgId: 1, scheduledAt: now, scheduledEndAt: null, defaultDurationSeconds: null }]],
      ]),
    )
    const runRows = new Map<string, Partial<CdrIngestionRun>>([
      ['fail-1', { slug: 'fail-1', status: 'failed', errorsSummary: { kind_errors: [] } }],
    ])
    const { ds, jobRuns } = makeMockDataSource(runRows)

    await runWithJobHeartbeat(
      ds,
      'cdr_visit_window',
      async () => {
        const res = await runVisitWindowRefreshTick({
          dataSource: ds,
          encryptedFields: {} as never,
          platformSettings: makePlatformSettings(),
          createHarvestService: () =>
            ({
              runHarvest: vi.fn().mockResolvedValue({ runSlug: 'fail-1' }),
            }) as unknown as CdrHarvestService,
          now: () => now,
        })
        return buildVisitWindowHeartbeatReturn(res)
      },
      { now: () => now },
    )
    expect([...jobRuns.values()][0]).toMatchObject({
      outcome: 'partial',
      errorCode: 'visit_window_org_failed',
    })

    // Tick-level throw -> heartbeat records 'failed'
    await expect(
      runWithJobHeartbeat(
        ds,
        'cdr_visit_window',
        async () => {
          const brokenSettings = {
            getVisitWindowRefreshEnabled: vi.fn().mockRejectedValue(new Error('db down')),
          } as never
          const res = await runVisitWindowRefreshTick({
            dataSource: ds,
            encryptedFields: {} as never,
            platformSettings: brokenSettings,
            now: () => now,
          })
          return buildVisitWindowHeartbeatReturn(res)
        },
        { now: () => now },
      ),
    ).rejects.toThrow('db down')
    expect([...jobRuns.values()][1]).toMatchObject({ outcome: 'failed' })
  })

  it('Bob 2 / FLO247P-10: runVisitWindowPullForOrg accepts caller-held lease without acquiring and classifies every error branch', async () => {
    const { org, connection } = makeOrgConn(9, 'direct-org')
    const { ds } = makeMockDataSource()
    const onHeartbeat = vi.fn().mockResolvedValue(undefined)
    const nowFn = () => new Date('2026-09-15T15:00:00.000Z')

    // 1. LostOrgIngestLeaseError -> status=interrupted, skip=lost_lease, no auth streak
    const lostRes = await runVisitWindowPullForOrg(
      {
        dataSource: ds,
        harvestService: {
          runHarvest: vi.fn().mockRejectedValue(new LostOrgIngestLeaseError(9, 'h1')),
        } as unknown as CdrHarvestService,
      },
      {
        org,
        connection,
        sourceRef: 'suno-visit-window-tier2',
        trigger: 'tier2',
        heldLease: { holder: 'external-qvr-221-lock', onHeartbeat },
        nowFn,
        signal: new AbortController().signal,
      },
    )
    expect(lostRes).toMatchObject({ status: 'interrupted', skipReason: 'lost_lease' })
    expect(acquireOrgIngestLease).not.toHaveBeenCalled()

    // 2. OrgIngestBusyError -> skipped already-running
    const busyRes = await runVisitWindowPullForOrg(
      {
        dataSource: ds,
        harvestService: {
          runHarvest: vi.fn().mockRejectedValue(new OrgIngestBusyError(9)),
        } as unknown as CdrHarvestService,
      },
      {
        org,
        connection,
        sourceRef: 'suno-visit-window-tier2',
        trigger: 'tier2',
        heldLease: { holder: 'external-qvr-221-lock', onHeartbeat },
        nowFn,
        signal: new AbortController().signal,
      },
    )
    expect(busyRes).toMatchObject({ status: 'skipped', skipReason: 'already-running' })

    // 3. HarvestBudgetAbortedError -> skipped time-budget with zero interrupted/failed tokens
    const budgetAc = new AbortController()
    budgetAc.abort(new HarvestBudgetAbortedError())
    const budgetRes = await runVisitWindowPullForOrg(
      {
        dataSource: ds,
        harvestService: {
          runHarvest: vi.fn().mockRejectedValue(new HarvestBudgetAbortedError()),
        } as unknown as CdrHarvestService,
      },
      {
        org,
        connection,
        sourceRef: 'suno-visit-window-tier2',
        trigger: 'tier2',
        heldLease: { holder: 'external-qvr-221-lock', onHeartbeat },
        nowFn,
        signal: budgetAc.signal,
      },
    )
    expect(budgetRes).toMatchObject({
      status: 'skipped',
      skipReason: 'time-budget',
      timeBudgetAborted: true,
    })

    // 4. SunoAuthError -> failed + increments auth streak via recordVisitWindowAuthFailure
    const onAuthFailure = vi.fn()
    const authRes = await runVisitWindowPullForOrg(
      {
        dataSource: ds,
        harvestService: {
          runHarvest: vi
            .fn()
            .mockRejectedValue(new SunoAuthError('secret-token-body', undefined, 401)),
        } as unknown as CdrHarvestService,
      },
      {
        org,
        connection,
        sourceRef: 'suno-visit-window-tier2',
        trigger: 'tier2',
        heldLease: { holder: 'external-qvr-221-lock', onHeartbeat },
        nowFn,
        signal: new AbortController().signal,
        onAuthFailure,
      },
    )
    expect(authRes).toMatchObject({ status: 'failed', error: 'Suno auth error (HTTP 401)' })
    expect(recordVisitWindowAuthFailure).toHaveBeenCalledWith(ds, connection.id, nowFn())
    expect(onAuthFailure).toHaveBeenCalledTimes(1)

    // 5. Generic error -> failed without incrementing auth streak
    vi.mocked(recordVisitWindowAuthFailure).mockClear()
    const errRes = await runVisitWindowPullForOrg(
      {
        dataSource: ds,
        harvestService: {
          runHarvest: vi.fn().mockRejectedValue(new TypeError('boom')),
        } as unknown as CdrHarvestService,
      },
      {
        org,
        connection,
        sourceRef: 'suno-visit-window-tier2',
        trigger: 'tier2',
        heldLease: { holder: 'external-qvr-221-lock', onHeartbeat },
        nowFn,
        signal: new AbortController().signal,
      },
    )
    expect(errRes).toMatchObject({ status: 'failed', error: 'TypeError' })
    expect(recordVisitWindowAuthFailure).not.toHaveBeenCalled()
    expect(renewOrgIngestLease).not.toHaveBeenCalled()

    // 6. Missing CdrIngestionRun row falls back to failed, non-Error throw falls back to Error
    const missingRowRes = await runVisitWindowPullForOrg(
      {
        dataSource: ds,
        harvestService: {
          runHarvest: vi.fn().mockResolvedValue({ runSlug: 'missing-run' }),
        } as unknown as CdrHarvestService,
      },
      {
        org,
        connection,
        sourceRef: 'suno-visit-window-catch-up',
        trigger: 'catch_up',
        heldLease: { holder: 'external-qvr-221-lock', onHeartbeat },
        nowFn,
        signal: new AbortController().signal,
      },
    )
    expect(missingRowRes.status).toBe('failed')

    const nonErrRes = await runVisitWindowPullForOrg(
      {
        dataSource: ds,
        harvestService: {
          runHarvest: vi.fn().mockRejectedValue('string-rejection'),
        } as unknown as CdrHarvestService,
      },
      {
        org,
        connection,
        sourceRef: 'suno-visit-window-catch-up',
        trigger: 'catch_up',
        heldLease: { holder: 'external-qvr-221-lock', onHeartbeat },
        nowFn,
        signal: new AbortController().signal,
      },
    )
    expect(nonErrRes).toMatchObject({ status: 'failed', error: 'Error' })
  })

  it('handles background lease renewal LostOrgIngestLeaseError, non-lost renew/release errors, external abort, and budget timer expiry', async () => {
    const now = new Date('2026-09-15T15:00:00.000Z')
    const c1 = makeOrgConn(1, 'renew-lost')
    vi.mocked(listAutoSyncEligibleConnections).mockResolvedValue([c1])
    vi.mocked(loadVisitWindowRoster).mockResolvedValue(
      new Map([
        [1, [{ orgId: 1, scheduledAt: now, scheduledEndAt: null, defaultDurationSeconds: null }]],
      ]),
    )

    // 1. Background lease renew throws transient error once, then LostOrgIngestLeaseError aborts orgAbort
    vi.mocked(renewOrgIngestLease)
      .mockRejectedValueOnce(new Error('transient db blip'))
      .mockRejectedValueOnce(new LostOrgIngestLeaseError(1, 'h-lost'))
    vi.mocked(releaseOrgIngestLease).mockRejectedValueOnce(new Error('release blip'))
    vi.mocked(releaseVisitWindowTickLease).mockRejectedValueOnce(new Error('tick release blip'))

    const { ds } = makeMockDataSource()
    const lostRes = await runVisitWindowRefreshTick({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: makePlatformSettings(),
      createHarvestService: () =>
        ({
          runHarvest: vi.fn(
            async (_orgId: number, _actor: null, opts: { signal?: AbortSignal }) =>
              new Promise((_resolve, reject) => {
                opts.signal?.addEventListener('abort', () => reject(opts.signal?.reason), {
                  once: true,
                })
              }),
          ),
        }) as unknown as CdrHarvestService,
      now: () => now,
      orgLeaseRenewMs: 5,
      budgetMs: 5_000,
      launchReserveMs: 0,
    })
    expect(lostRes.results[0]).toMatchObject({ status: 'interrupted', skipReason: 'lost_lease' })

    // 2. Budget timer fires mid-harvest and aborts via HarvestBudgetAbortedError
    vi.mocked(renewOrgIngestLease).mockResolvedValue(undefined)
    vi.mocked(releaseOrgIngestLease).mockResolvedValue(undefined)
    vi.mocked(releaseVisitWindowTickLease).mockResolvedValue(undefined)

    const budgetRes = await runVisitWindowRefreshTick({
      dataSource: ds,
      encryptedFields: {} as never,
      platformSettings: makePlatformSettings(),
      createHarvestService: () =>
        ({
          runHarvest: vi.fn(
            async (_orgId: number, _actor: null, opts: { signal?: AbortSignal }) =>
              new Promise((_resolve, reject) => {
                opts.signal?.addEventListener('abort', () => reject(opts.signal?.reason), {
                  once: true,
                })
              }),
          ),
        }) as unknown as CdrHarvestService,
      now: () => now,
      budgetMs: 25,
      launchReserveMs: 0,
      orgLeaseRenewMs: 1_000,
    })
    expect(budgetRes.results[0]).toMatchObject({
      status: 'skipped',
      skipReason: 'time-budget',
      timeBudgetAborted: true,
    })

    // 3. External signal already aborted -> skips immediately on time-budget
    const extAc = new AbortController()
    extAc.abort()
    const extRes = await runVisitWindowRefreshTick(
      {
        dataSource: ds,
        encryptedFields: {} as never,
        platformSettings: makePlatformSettings(),
        createHarvestService: () => ({ runHarvest: vi.fn() }) as unknown as CdrHarvestService,
        now: () => now,
      },
      { signal: extAc.signal },
    )
    expect(extRes.results[0]).toMatchObject({ status: 'skipped', skipReason: 'time-budget' })
  })
})
