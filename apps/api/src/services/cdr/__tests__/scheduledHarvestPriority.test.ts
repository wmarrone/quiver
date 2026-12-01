import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { CDR_AUDIT_ACTIONS } from '../../../audit/cdrAuditActions'
import { AuditLog } from '../../../entities/AuditLog'
import { CdrInboundFile } from '../../../entities/CdrInboundFile'
import { CdrIngestAcquireLatch } from '../../../entities/CdrIngestAcquireLatch'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { CdrOrgIngestLease } from '../../../entities/CdrOrgIngestLease'
import type { Org } from '../../../entities/Org'
import { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import type { EncryptedFieldService } from '../../crypto/EncryptedFieldService'
import type { PlatformSettingsService } from '../../platformSettings/PlatformSettingsService'
import { isOrgDueForScheduledHarvest } from '../autoSyncSchedule'
import type { CdrHarvestService } from '../CdrHarvestService'
import {
  acquireOrgIngestLease,
  createVisitWindowLeaseHolder,
  releaseOrgIngestLease,
  renewOrgIngestLease,
  VISIT_WINDOW_ORG_LEASE_MS,
} from '../orgIngestLease'
import { runScheduledHarvestTick } from '../scheduledHarvestJob'
import {
  acquireScheduledOrgIngestLeaseWithWait,
  isScheduledPriorityActive,
  withScheduledHarvestPriority,
} from '../scheduledHarvestPriority'
import { SCHEDULED_INCREMENTAL_SOURCE_REF } from '../staleIngestRuns'

type InMemoryLeaseState = {
  latch: {
    id: number
    scheduledPriorityHolder: string | null
    scheduledPriorityExpiresAt: Date | null
  }
  leases: Map<number, CdrOrgIngestLease>
  runs: Array<{
    id: string
    orgId: number
    sourceRef: string
    status: string
    updatedAt: Date
    finishedAt?: Date | null
    errorsSummary?: Record<string, unknown> | null
  }>
  connections: OrgEhrConnection[]
  audits: Array<Record<string, unknown>>
  connectionUpdates: Array<{ id: number; patch: Record<string, unknown> }>
}

function makeInMemoryLeaseDs(
  initialRuns: InMemoryLeaseState['runs'] = [],
  initialConnections: OrgEhrConnection[] = [],
): {
  ds: DataSource
  state: InMemoryLeaseState
} {
  const state: InMemoryLeaseState = {
    latch: { id: 1, scheduledPriorityHolder: null, scheduledPriorityExpiresAt: null },
    leases: new Map(),
    runs: [...initialRuns],
    connections: [...initialConnections],
    audits: [],
    connectionUpdates: [],
  }

  const latchRepo = {
    findOne: vi.fn(async () => ({ ...state.latch })),
    update: vi.fn(
      async (
        criteria: { id?: number; scheduledPriorityHolder?: string },
        patch: Partial<InMemoryLeaseState['latch']>,
      ) => {
        if (
          criteria.scheduledPriorityHolder != null &&
          criteria.scheduledPriorityHolder !== state.latch.scheduledPriorityHolder
        ) {
          return { affected: 0 }
        }
        state.latch = { ...state.latch, ...patch }
        return { affected: 1 }
      },
    ),
  }

  const leaseRepo = {
    find: vi.fn(async () => [...state.leases.values()]),
    findOne: vi.fn(async ({ where }: { where: { orgId: number } }) => {
      return state.leases.get(where.orgId) ?? null
    }),
    save: vi.fn(async (row: CdrOrgIngestLease) => {
      state.leases.set(row.orgId, { ...row })
      return row
    }),
    insert: vi.fn(async (row: Partial<CdrOrgIngestLease>) => {
      const orgId = Number(row.orgId)
      if (state.leases.has(orgId)) {
        const err = new Error('Duplicate entry') as Error & { code?: string }
        err.code = 'ER_DUP_ENTRY'
        throw err
      }
      state.leases.set(orgId, { ...(row as CdrOrgIngestLease) })
      return { identifiers: [{ orgId }] }
    }),
    update: vi.fn(
      async (
        criteria: { orgId: number; holder?: string },
        patch: Partial<CdrOrgIngestLease>,
      ) => {
        const existing = state.leases.get(criteria.orgId)
        if (existing == null) return { affected: 0 }
        if (criteria.holder != null && existing.holder !== criteria.holder) return { affected: 0 }
        state.leases.set(criteria.orgId, { ...existing, ...patch })
        return { affected: 1 }
      },
    ),
    create: vi.fn((data: Partial<CdrOrgIngestLease>) => ({ ...data }) as CdrOrgIngestLease),
    delete: vi.fn(async (criteria: { orgId: number; holder?: string }) => {
      const existing = state.leases.get(criteria.orgId)
      if (existing == null) return { affected: 0 }
      if (criteria.holder != null && existing.holder !== criteria.holder) return { affected: 0 }
      state.leases.delete(criteria.orgId)
      return { affected: 1 }
    }),
  }

  const runRepo = {
    findOne: vi.fn(async ({ where }: { where: { orgId: number; status: string } }) => {
      return (
        state.runs.find((r) => r.orgId === where.orgId && r.status === where.status) ?? null
      )
    }),
    update: vi.fn(
      async (
        criteria: { orgId?: number; status: string },
        patch: { status?: string; finishedAt?: Date | null },
      ) => {
        if (criteria.orgId == null) {
          return { affected: 0 }
        }
        let affected = 0
        for (const r of state.runs) {
          if (r.orgId === criteria.orgId && r.status === criteria.status) {
            if (patch.status != null) r.status = patch.status
            if (patch.finishedAt !== undefined) r.finishedAt = patch.finishedAt
            affected++
          }
        }
        return { affected }
      },
    ),
  }

  const connRepo = {
    createQueryBuilder: vi.fn(() => {
      const qb = {
        innerJoinAndSelect: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getMany: vi.fn(async () => state.connections),
      }
      return qb
    }),
    update: vi.fn(async (id: number, patch: Record<string, unknown>) => {
      state.connectionUpdates.push({ id, patch })
      return { affected: 1 }
    }),
  }

  const inboundFileRepo = {
    createQueryBuilder: vi.fn(() => {
      const qb = {
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getCount: vi.fn(async () => 0),
      }
      return qb
    }),
  }

  const auditRepo = {
    extend: vi.fn(() => ({
      insert: vi.fn(async (row: Record<string, unknown>) => {
        state.audits.push(row)
        return { identifiers: [{ id: state.audits.length }] }
      }),
    })),
  }

  const getRepository = (entity: unknown) => {
    if (entity === CdrIngestAcquireLatch) return latchRepo
    if (entity === CdrOrgIngestLease) return leaseRepo
    if (entity === CdrIngestionRun) return runRepo
    if (entity === OrgEhrConnection) return connRepo
    if (entity === CdrInboundFile) return inboundFileRepo
    if (entity === AuditLog) return auditRepo
    throw new Error(`unexpected repo ${String(entity)}`)
  }

  const createQueryBuilder = () => {
    let targetEntity: unknown = null
    let setPatch: Record<string, unknown> = {}
    let whereParams: Record<string, unknown> = {}
    const qb = {
      update: vi.fn((entity: unknown) => {
        targetEntity = entity
        return qb
      }),
      set: vi.fn((patch: Record<string, unknown>) => {
        setPatch = patch
        return qb
      }),
      where: vi.fn((_sql: string, params?: Record<string, unknown>) => {
        whereParams = { ...whereParams, ...(params ?? {}) }
        return qb
      }),
      andWhere: vi.fn((_sql: string, params?: Record<string, unknown>) => {
        whereParams = { ...whereParams, ...(params ?? {}) }
        return qb
      }),
      execute: vi.fn(async () => {
        if (targetEntity === CdrOrgIngestLease) {
          const existing = state.leases.get(Number(whereParams.orgId))
          if (existing == null || existing.holder !== whereParams.holder) {
            return { affected: 0 }
          }
          state.leases.set(existing.orgId, { ...existing, ...(setPatch as Partial<CdrOrgIngestLease>) })
          return { affected: 1 }
        }
        if (targetEntity === CdrIngestionRun) {
          let affected = 0
          for (const run of state.runs) {
            if (
              run.orgId === Number(whereParams.orgId) &&
              run.status === 'running'
            ) {
              run.status = 'interrupted'
              run.finishedAt = (setPatch.finishedAt as Date | undefined) ?? new Date()
              affected++
            }
          }
          return { affected }
        }
        return { affected: 0 }
      }),
    }
    return qb
  }

  const ds = {
    getRepository,
    createQueryBuilder,
    transaction: vi.fn(async (fn: (m: unknown) => Promise<unknown>) =>
      fn({ getRepository, createQueryBuilder }),
    ),
  } as unknown as DataSource

  return { ds, state }
}

describe('scheduledHarvestPriority + visit-window lease coordination (QVR-247-AC19, AC28 c, Bob BLOCKER/1/#2)', () => {
  it('prevents starvation at cap 1 and cap 2: blocks visit-window reclaim, waits without pre-empting, and acquires on release', async () => {
    for (const maxConcurrent of [1, 2]) {
      let nowMs = new Date('2026-09-15T15:00:00.000Z').getTime()
      const nowFn = () => new Date(nowMs)
      const { ds, state } = makeInMemoryLeaseDs()
      const vwHolder = createVisitWindowLeaseHolder()
      const caps = { maxConcurrent, maxConcurrentHeavy: 1 }

      // Visit-window saturates every slot (1/1 or 2/2)
      for (let i = 1; i <= maxConcurrent; i++) {
        const acq = await acquireOrgIngestLease(ds, {
          orgId: i,
          holder: vwHolder,
          class: 'incremental',
          countTowardCap: true,
          caps,
          now: nowFn(),
          leaseMs: VISIT_WINDOW_ORG_LEASE_MS,
          yieldToScheduled: true,
        })
        expect(acq).toEqual({ ok: true, tookOverStale: false })
      }

      const schedHolder = 'cdr-harvest-sched-1'
      let polls = 0
      const acquired = await withScheduledHarvestPriority(
        ds,
        schedHolder,
        async () => {
          expect(await isScheduledPriorityActive(ds, nowFn())).toBe(true)

          // While priority gate is active, visit-window is blocked even before slots free
          const vwBlocked = await acquireOrgIngestLease(ds, {
            orgId: 99,
            holder: vwHolder,
            class: 'incremental',
            countTowardCap: true,
            caps,
            now: nowFn(),
            leaseMs: VISIT_WINDOW_ORG_LEASE_MS,
            yieldToScheduled: true,
          })
          expect(vwBlocked).toEqual({ ok: false, reason: 'scheduled-priority' })

          return acquireScheduledOrgIngestLeaseWithWait(ds, {
            orgId: 10,
            holder: schedHolder,
            class: 'incremental',
            countTowardCap: true,
            caps,
            nowFn,
            waitMs: 10_000,
            pollMs: 1_000,
            sleep: async (ms) => {
              polls++
              nowMs += ms
              if (polls === 2) {
                // Visit-window finishes org 1 and releases its slot; another visit-window tick tries to grab it
                await releaseOrgIngestLease(ds, 1, vwHolder)
                const vwReclaim = await acquireOrgIngestLease(ds, {
                  orgId: 11,
                  holder: vwHolder,
                  class: 'incremental',
                  countTowardCap: true,
                  caps,
                  now: nowFn(),
                  leaseMs: VISIT_WINDOW_ORG_LEASE_MS,
                  yieldToScheduled: true,
                })
                expect(vwReclaim).toEqual({ ok: false, reason: 'scheduled-priority' })
              }
            },
          })
        },
        { now: nowFn },
      )

      expect(acquired).toEqual({ ok: true, tookOverStale: false })
      expect(polls).toBe(2)
      expect(state.leases.get(10)?.holder).toBe(schedHolder)
      // Priority gate is cleared on exit
      expect(await isScheduledPriorityActive(ds, nowFn())).toBe(false)
      expect(state.latch.scheduledPriorityHolder).toBeNull()
    }
  })

  it('waits for same-org visit-window lease to release and acquires cleanly', async () => {
    let nowMs = new Date('2026-09-15T15:00:00.000Z').getTime()
    const nowFn = () => new Date(nowMs)
    const { ds } = makeInMemoryLeaseDs()
    const vwHolder = createVisitWindowLeaseHolder()
    const caps = { maxConcurrent: 2, maxConcurrentHeavy: 1 }

    await acquireOrgIngestLease(ds, {
      orgId: 7,
      holder: vwHolder,
      class: 'incremental',
      countTowardCap: true,
      caps,
      now: nowFn(),
      leaseMs: VISIT_WINDOW_ORG_LEASE_MS,
      yieldToScheduled: true,
    })

    let polls = 0
    const res = await withScheduledHarvestPriority(
      ds,
      'sched-same-org',
      () =>
        acquireScheduledOrgIngestLeaseWithWait(ds, {
          orgId: 7,
          holder: 'sched-same-org',
          class: 'incremental',
          countTowardCap: true,
          caps,
          nowFn,
          waitMs: 5_000,
          pollMs: 1_000,
          sleep: async (ms) => {
            polls++
            nowMs += ms
            if (polls === 1) await releaseOrgIngestLease(ds, 7, vwHolder)
          },
        }),
      { now: nowFn },
    )
    expect(res).toEqual({ ok: true, tookOverStale: false })
    expect(polls).toBe(1)
  })

  it('Bob 1: returns original skip reason when 270s wait expires and clears priority latch in finally', async () => {
    let nowMs = new Date('2026-09-15T15:00:00.000Z').getTime()
    const nowFn = () => new Date(nowMs)
    const { ds, state } = makeInMemoryLeaseDs()
    const vwHolder = createVisitWindowLeaseHolder()
    const caps = { maxConcurrent: 1, maxConcurrentHeavy: 1 }

    // Keep visit-window lease alive across the entire wait via long leaseMs
    await acquireOrgIngestLease(ds, {
      orgId: 1,
      holder: vwHolder,
      class: 'incremental',
      countTowardCap: true,
      caps,
      now: nowFn(),
      leaseMs: 600_000,
      yieldToScheduled: true,
    })

    const sleepSpy = vi.fn(async (ms: number) => {
      nowMs += ms
    })
    const res = await withScheduledHarvestPriority(
      ds,
      'sched-timeout',
      () =>
        acquireScheduledOrgIngestLeaseWithWait(ds, {
          orgId: 2,
          holder: 'sched-timeout',
          class: 'incremental',
          countTowardCap: true,
          caps,
          nowFn,
          waitMs: 3_000,
          pollMs: 1_000,
          sleep: sleepSpy,
        }),
      { now: nowFn },
    )

    expect(res).toEqual({ ok: false, reason: 'concurrency-cap', blockedByVisitWindow: true })
    expect(sleepSpy).toHaveBeenCalledTimes(3)
    expect(state.latch.scheduledPriorityHolder).toBeNull()
    expect(state.latch.scheduledPriorityExpiresAt).toBeNull()
  })

  it('Bob 1 (job-level): wait expiry through runScheduledHarvestTick skips with concurrency-cap, logs + audits skip, keeps practice due, and clears priority gate', async () => {
    // Tuesday 2026-09-15 10:00 CT (15:00 UTC) — inside 06:00-21:00 CT window
    let nowMs = new Date('2026-09-15T15:00:00.000Z').getTime()
    const nowFn = () => new Date(nowMs)
    const lastSuccessAt = new Date(nowMs - 45 * 60_000)

    const org = {
      id: 2,
      slug: 'due-clinic',
      ehrSystem: 'suno',
      ehrPracticeId: 'prac-due-2',
    } as unknown as Org

    const connection = {
      id: 202,
      orgId: 2,
      org,
      autoSyncEnabled: true,
      autoSyncIntervalMinutes: null,
      autoSyncPausedAt: null,
      autoSyncPauseReason: null,
      lastTestStatus: 'success',
      lastScheduledFinishedAt: lastSuccessAt,
      lastScheduledSuccessAt: lastSuccessAt,
      scheduledFailureStreak: 0,
      pendingFullResyncAt: null,
      pendingFileImportAt: null,
      billingIdsRemappedAt: new Date('2026-08-01T00:00:00.000Z'),
    } as unknown as OrgEhrConnection

    const { ds, state } = makeInMemoryLeaseDs([], [connection])
    const vwHolder = createVisitWindowLeaseHolder()
    const caps = { maxConcurrent: 1, maxConcurrentHeavy: 1 }

    // Visit-window holds the sole cap slot for longer than the short priority wait
    const vwAcq = await acquireOrgIngestLease(ds, {
      orgId: 1,
      holder: vwHolder,
      class: 'incremental',
      countTowardCap: true,
      caps,
      now: nowFn(),
      leaseMs: 600_000,
      yieldToScheduled: true,
    })
    expect(vwAcq).toEqual({ ok: true, tookOverStale: false })
    expect(isOrgDueForScheduledHarvest(connection, 30, nowFn())).toBe(true)

    const runHarvestSpy = vi.fn()
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const sleepSpy = vi.fn(async (ms: number) => {
      nowMs += ms
    })

    try {
      const tick = await runScheduledHarvestTick({
        dataSource: ds,
        encryptedFields: {} as EncryptedFieldService,
        platformSettings: {
          getAutoSyncIntervalMinutes: vi.fn(async () => 30),
          getScheduledHarvestCaps: vi.fn(async () => caps),
        } as unknown as PlatformSettingsService,
        createHarvestService: () =>
          ({ runHarvest: runHarvestSpy }) as unknown as CdrHarvestService,
        now: nowFn,
        holderId: 'cdr-harvest-wait-expiry-job',
        priorityWaitMs: 3_000,
        priorityPollMs: 1_000,
        sleep: sleepSpy,
      })

      expect(tick.results).toEqual([
        {
          orgId: 2,
          orgSlug: 'due-clinic',
          status: 'skipped',
          skipReason: 'concurrency-cap',
        },
      ])
      expect(runHarvestSpy).not.toHaveBeenCalled()
      expect(sleepSpy).toHaveBeenCalledTimes(3)

      // Existing skip log line emitted
      expect(logSpy).toHaveBeenCalledWith(
        '[cdr-harvest] org=due-clinic status=skipped skip=concurrency-cap',
      )

      // Existing skip audit row written
      const orgTerminalAudits = state.audits.filter(
        (a) => a.action === CDR_AUDIT_ACTIONS.scheduledHarvest.orgTerminal,
      )
      expect(orgTerminalAudits).toHaveLength(1)
      expect(orgTerminalAudits[0]).toMatchObject({
        action: CDR_AUDIT_ACTIONS.scheduledHarvest.orgTerminal,
        effectiveOrgId: 2,
        resourceType: 'org',
        resourceId: 2,
        details: expect.objectContaining({
          orgSlug: 'due-clinic',
          status: 'skipped',
          skipReason: 'concurrency-cap',
          sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
        }),
      })

      // No scheduled outcome recorded — connection timestamps & streak untouched, practice stays due
      expect(state.connectionUpdates).toHaveLength(0)
      expect(connection.lastScheduledFinishedAt).toEqual(lastSuccessAt)
      expect(connection.lastScheduledSuccessAt).toEqual(lastSuccessAt)
      expect(connection.scheduledFailureStreak).toBe(0)
      expect(isOrgDueForScheduledHarvest(connection, 30, nowFn())).toBe(true)

      // Priority gate / latch cleared
      expect(state.latch.scheduledPriorityHolder).toBeNull()
      expect(state.latch.scheduledPriorityExpiresAt).toBeNull()
      expect(await isScheduledPriorityActive(ds, nowFn())).toBe(false)
    } finally {
      logSpy.mockRestore()
    }
  })

  it('does NOT wait when blocked only by another scheduled/attended holder', async () => {
    const now = new Date('2026-09-15T15:00:00.000Z')
    const { ds } = makeInMemoryLeaseDs()
    const caps = { maxConcurrent: 1, maxConcurrentHeavy: 1 }

    await acquireOrgIngestLease(ds, {
      orgId: 1,
      holder: 'cdr-harvest-other',
      class: 'incremental',
      countTowardCap: true,
      caps,
      now,
    })

    const sleepSpy = vi.fn()
    const res = await acquireScheduledOrgIngestLeaseWithWait(ds, {
      orgId: 2,
      holder: 'cdr-harvest-me',
      class: 'incremental',
      countTowardCap: true,
      caps,
      nowFn: () => now,
      sleep: sleepSpy,
    })
    expect(res).toEqual({ ok: false, reason: 'concurrency-cap' })
    expect(sleepSpy).not.toHaveBeenCalled()
  })

  it('Bob #2: short 90s visit-window lease stays protected while renewed every 30s, then allows clean crash takeover past 90s', async () => {
    const t0 = new Date('2026-09-15T15:00:00.000Z')
    const { ds, state } = makeInMemoryLeaseDs([
      {
        id: 'run-other-org',
        orgId: 6,
        sourceRef: 'suno-visit-window-tier2',
        status: 'running',
        updatedAt: t0,
      },
    ])
    const vwHolder = createVisitWindowLeaseHolder()
    expect(vwHolder).toMatch(/^cdr-visit-window-[0-9a-f-]{36}$/)
    const caps = { maxConcurrent: 2, maxConcurrentHeavy: 1 }

    const initialAcq = await acquireOrgIngestLease(ds, {
      orgId: 5,
      holder: vwHolder,
      class: 'incremental',
      countTowardCap: true,
      caps,
      now: t0,
      leaseMs: VISIT_WINDOW_ORG_LEASE_MS,
      yieldToScheduled: true,
    })
    expect(initialAcq).toEqual({ ok: true, tookOverStale: false })

    // Run row is created once the per-org lease is held
    state.runs.unshift({
      id: 'run-vw-1',
      orgId: 5,
      sourceRef: 'suno-visit-window-tier2',
      status: 'running',
      updatedAt: t0,
    })

    // At +60s, holder renews for another 90s (expires at +150s); second caller is still blocked
    const t60 = new Date(t0.getTime() + 60_000)
    state.runs[0]!.updatedAt = t60
    await renewOrgIngestLease(ds, 5, vwHolder, { now: t60, leaseMs: VISIT_WINDOW_ORG_LEASE_MS })
    const blocked = await acquireOrgIngestLease(ds, {
      orgId: 5,
      holder: 'cdr-harvest-next',
      class: 'incremental',
      countTowardCap: true,
      caps,
      now: new Date(t0.getTime() + 120_000),
    })
    expect(blocked).toEqual({ ok: false, reason: 'already-running', blockedByVisitWindow: true })

    // Holder crashes (no renewal past +60s). At +151s (>90s past last renew), next caller takes over cleanly
    const t151 = new Date(t0.getTime() + 151_000)
    const takeover = await acquireOrgIngestLease(ds, {
      orgId: 5,
      holder: 'cdr-harvest-next',
      class: 'incremental',
      countTowardCap: true,
      caps,
      now: t151,
    })
    expect(takeover).toEqual({ ok: true, tookOverStale: true })
    expect(state.runs[0]!.status).toBe('interrupted')
    // Unrelated org's running row is untouched
    expect(state.runs[1]!.status).toBe('running')
  })

  it('throws when latch id=1 is missing and handles real default sleep + abort signal', async () => {
    const missingDs = {
      transaction: vi.fn(async (fn: (m: unknown) => Promise<unknown>) =>
        fn({ getRepository: () => ({ findOne: vi.fn(async () => null) }) }),
      ),
    } as unknown as DataSource
    await expect(
      withScheduledHarvestPriority(missingDs, 'h1', async () => 'never'),
    ).rejects.toThrow(/cdr_ingest_acquire_latch id=1 is missing/i)

    // Real default sleepForPriorityPoll wakes up cleanly AND exits early on AbortSignal
    const { ds } = makeInMemoryLeaseDs()
    const now = new Date()
    const vwHolder = createVisitWindowLeaseHolder()
    const caps = { maxConcurrent: 1, maxConcurrentHeavy: 1 }
    await acquireOrgIngestLease(ds, {
      orgId: 1,
      holder: vwHolder,
      class: 'incremental',
      countTowardCap: true,
      caps,
      now,
      leaseMs: 600_000,
      yieldToScheduled: true,
    })

    const ac = new AbortController()
    setTimeout(() => ac.abort(), 15)
    const abortedRes = await withScheduledHarvestPriority(ds, 'sched-abort', () =>
      acquireScheduledOrgIngestLeaseWithWait(ds, {
        orgId: 2,
        holder: 'sched-abort',
        class: 'incremental',
        countTowardCap: true,
        caps,
        nowFn: () => now,
        waitMs: 5_000,
        pollMs: 2_000,
        signal: ac.signal,
      }),
    )
    expect(abortedRes).toEqual({ ok: false, reason: 'concurrency-cap', blockedByVisitWindow: true })

    // Short normal timer completion in default sleep
    const timedOut = await withScheduledHarvestPriority(ds, 'sched-short', () =>
      acquireScheduledOrgIngestLeaseWithWait(ds, {
        orgId: 2,
        holder: 'sched-short',
        class: 'incremental',
        countTowardCap: true,
        caps,
        waitMs: 15,
        pollMs: 5,
      }),
    )
    expect(timedOut).toEqual({ ok: false, reason: 'concurrency-cap', blockedByVisitWindow: true })
  })
})
