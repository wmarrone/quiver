import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { AuditLog } from '../../../../entities/AuditLog'
import { CdrInboundFile } from '../../../../entities/CdrInboundFile'
import { CdrIngestAcquireLatch } from '../../../../entities/CdrIngestAcquireLatch'
import { CdrIngestionRun } from '../../../../entities/CdrIngestionRun'
import { CdrOrgIngestLease } from '../../../../entities/CdrOrgIngestLease'
import { CdrVisit } from '../../../../entities/CdrVisit'
import { CdrVisitWindowTickLease } from '../../../../entities/CdrVisitWindowTickLease'
import type { Org } from '../../../../entities/Org'
import { OrgEhrConnection } from '../../../../entities/OrgEhrConnection'
import { PlatformJobRun } from '../../../../entities/PlatformJobRun'
import type { EncryptedFieldService } from '../../../crypto/EncryptedFieldService'
import type { PlatformSettingsService } from '../../../platformSettings/PlatformSettingsService'
import type { CdrHarvestService } from '../../CdrHarvestService'
import { acquireOrgIngestLease } from '../../orgIngestLease'
import { VISIT_WINDOW_CATCH_UP_SOURCE_REF } from '../../staleIngestRuns'
import { runVisitWindowRefreshTick } from '../visitWindowRefreshJob'

type StoredVisit = {
  orgId: number
  scheduledAt: Date
  scheduledEndAt: Date | null
  status: string | null
  deactivatedAt: Date | null
  defaultDurationSeconds: number | null
}

type StoredRun = {
  id: string
  slug: string
  orgId: number
  sourceRef: string
  status: string
  startedAt: Date
  updatedAt: Date
  finishedAt: Date | null
  recordsSeen: number
  recordsWritten: number
  errorsSummary: Record<string, unknown> | null
}

/**
 * Stateful in-memory DataSource that evaluates real query predicates (visit roster window,
 * catch-up dedup `started_at >= todayOpenUtc`, scheduled-active, org leases, tick lease,
 * acquire latch) so `runVisitWindowRefreshTick` runs end-to-end with zero module mocks.
 */
function createStatefulVisitWindowDs(opts: {
  connections: OrgEhrConnection[]
  visits: StoredVisit[]
  onCapSkip?: () => void
}) {
  const state = {
    tickLease: {
      id: 1,
      holder: '',
      acquiredAt: new Date(0),
      expiresAt: new Date(0),
    } as CdrVisitWindowTickLease,
    latch: {
      id: 1,
      scheduledPriorityHolder: null as string | null,
      scheduledPriorityExpiresAt: null as Date | null,
    },
    leases: new Map<number, CdrOrgIngestLease>(),
    runs: [] as StoredRun[],
    audits: [] as Array<Record<string, unknown>>,
    connections: opts.connections,
    visits: opts.visits,
  }

  let txChain = Promise.resolve()
  const runSerializedTx = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = txChain.then(fn, fn)
    txChain = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  const tickLeaseRepo = {
    findOne: vi.fn(async () => ({ ...state.tickLease })),
    save: vi.fn(async (row: CdrVisitWindowTickLease) => {
      state.tickLease = { ...row }
      return row
    }),
  }

  const latchRepo = {
    findOne: vi.fn(async () => ({ ...state.latch })),
    update: vi.fn(
      async (
        criteria: { id?: number; scheduledPriorityHolder?: string },
        patch: Partial<typeof state.latch>,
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
    delete: vi.fn(async (criteria: { orgId?: number; holder?: string }) => {
      if (criteria.orgId != null) {
        const existing = state.leases.get(criteria.orgId)
        if (existing == null) return { affected: 0 }
        if (criteria.holder != null && existing.holder !== criteria.holder) return { affected: 0 }
        state.leases.delete(criteria.orgId)
        return { affected: 1 }
      }
      let affected = 0
      for (const [orgId, row] of state.leases.entries()) {
        if (criteria.holder == null || row.holder === criteria.holder) {
          state.leases.delete(orgId)
          affected++
        }
      }
      return { affected }
    }),
  }

  const connRepo = {
    createQueryBuilder: vi.fn(() => {
      const qb = {
        innerJoinAndSelect: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        getMany: vi.fn(async () =>
          state.connections.filter(
            (c) =>
              c.autoSyncEnabled &&
              c.autoSyncPausedAt == null &&
              c.lastTestStatus === 'success' &&
              c.org?.ehrSystem != null &&
              c.org?.ehrPracticeId != null,
          ),
        ),
      }
      return qb
    }),
  }

  const visitRepo = {
    createQueryBuilder: vi.fn(() => {
      const params: Record<string, unknown> = {}
      const qb = {
        leftJoin: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        where: vi.fn((_sql: string, p?: Record<string, unknown>) => {
          Object.assign(params, p ?? {})
          return qb
        }),
        andWhere: vi.fn((_sql: string, p?: Record<string, unknown>) => {
          Object.assign(params, p ?? {})
          return qb
        }),
        getRawMany: vi.fn(async () => {
          const orgIds = new Set((params.orgIds as number[] | undefined) ?? [])
          const windowStart = params.windowStart as Date
          const windowEnd = params.windowEnd as Date
          return state.visits
            .filter(
              (v) =>
                orgIds.has(v.orgId) &&
                v.deactivatedAt == null &&
                v.scheduledAt.getTime() >= windowStart.getTime() &&
                v.scheduledAt.getTime() <= windowEnd.getTime(),
            )
            .map((v) => ({
              orgId: v.orgId,
              scheduledAt: v.scheduledAt,
              scheduledEndAt: v.scheduledEndAt,
              status: v.status,
              deactivatedAt: v.deactivatedAt,
              defaultDurationSeconds: v.defaultDurationSeconds,
            }))
        }),
      }
      return qb
    }),
  }

  const runRepo = {
    findOne: vi.fn(
      async ({ where }: { where: { slug?: string; orgId?: number; status?: string } }) => {
        if (where.slug != null) {
          return state.runs.find((r) => r.slug === where.slug) ?? null
        }
        return (
          state.runs.find(
            (r) =>
              (where.orgId == null || r.orgId === where.orgId) &&
              (where.status == null || r.status === where.status),
          ) ?? null
        )
      },
    ),
    update: vi.fn(async () => ({ affected: 0 })),
    createQueryBuilder: vi.fn(() => {
      const params: Record<string, unknown> = {}
      let grouped = false
      const qb = {
        select: vi.fn().mockReturnThis(),
        addSelect: vi.fn().mockReturnThis(),
        where: vi.fn((_sql: string, p?: Record<string, unknown>) => {
          Object.assign(params, p ?? {})
          return qb
        }),
        andWhere: vi.fn((_sql: string, p?: Record<string, unknown>) => {
          Object.assign(params, p ?? {})
          return qb
        }),
        groupBy: vi.fn(() => {
          grouped = true
          return qb
        }),
        getRawMany: vi.fn(async () => {
          const orgIds = new Set((params.orgIds as number[] | undefined) ?? [])
          const refs = new Set((params.refs as string[] | undefined) ?? [])
          const scoped = state.runs.filter(
            (r) => orgIds.has(r.orgId) && (refs.size === 0 || refs.has(r.sourceRef)),
          )

          // findAlreadyCaughtUpOrgIds: r.started_at >= :todayOpenUtc
          if (params.todayOpenUtc instanceof Date) {
            const cutoffMs = params.todayOpenUtc.getTime()
            const matched = new Set<number>()
            for (const r of scoped) {
              if (r.startedAt.getTime() >= cutoffMs) matched.add(r.orgId)
            }
            return [...matched].map((orgId) => ({ orgId }))
          }

          // findScheduledActiveOrgIds: r.status = :running OR r.started_at >= :cutoff
          if (params.cutoff instanceof Date) {
            const cutoffMs = params.cutoff.getTime()
            return scoped
              .filter((r) => r.status === params.running || r.startedAt.getTime() >= cutoffMs)
              .map((r) => ({
                orgId: r.orgId,
                status: r.status,
                startedAt: r.startedAt,
                updatedAt: r.updatedAt,
              }))
          }

          // findLastVisitWindowStartedAtByOrg: MAX(r.started_at) GROUP BY r.org_id
          if (grouped) {
            const maxByOrg = new Map<number, Date>()
            for (const r of scoped) {
              const prev = maxByOrg.get(r.orgId)
              if (prev == null || r.startedAt.getTime() > prev.getTime()) {
                maxByOrg.set(r.orgId, r.startedAt)
              }
            }
            return [...maxByOrg.entries()].map(([orgId, lastStartedAt]) => ({
              orgId,
              lastStartedAt,
            }))
          }

          return []
        }),
      }
      return qb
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

  const platformJobRunRepo = {
    createQueryBuilder: vi.fn(() => {
      const qb = {
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        addOrderBy: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        getMany: vi.fn(async () => []),
      }
      return qb
    }),
  }

  const getRepository = (entity: unknown) => {
    if (entity === CdrVisitWindowTickLease) return tickLeaseRepo
    if (entity === CdrIngestAcquireLatch) return latchRepo
    if (entity === CdrOrgIngestLease) return leaseRepo
    if (entity === OrgEhrConnection) return connRepo
    if (entity === CdrVisit) return visitRepo
    if (entity === CdrIngestionRun) return runRepo
    if (entity === CdrInboundFile) return inboundFileRepo
    if (entity === AuditLog) return auditRepo
    if (entity === PlatformJobRun) return platformJobRunRepo
    throw new Error(`Unexpected repository requested: ${String(entity)}`)
  }

  const createQueryBuilder = () => {
    let target: unknown = null
    let setPatch: Record<string, unknown> = {}
    let whereParams: Record<string, unknown> = {}
    const qb = {
      update: vi.fn((entity: unknown) => {
        target = entity
        return qb
      }),
      set: vi.fn((patch: Record<string, unknown>) => {
        setPatch = patch
        return qb
      }),
      where: vi.fn((_sql: string, p?: Record<string, unknown>) => {
        whereParams = { ...whereParams, ...(p ?? {}) }
        return qb
      }),
      andWhere: vi.fn((_sql: string, p?: Record<string, unknown>) => {
        whereParams = { ...whereParams, ...(p ?? {}) }
        return qb
      }),
      execute: vi.fn(async () => {
        if (target === CdrVisitWindowTickLease) {
          if (state.tickLease.holder !== whereParams.holder) return { affected: 0 }
          state.tickLease = {
            ...state.tickLease,
            ...(setPatch as Partial<CdrVisitWindowTickLease>),
          }
          return { affected: 1 }
        }
        if (target === CdrOrgIngestLease) {
          const existing = state.leases.get(Number(whereParams.orgId))
          if (existing == null || existing.holder !== whereParams.holder) return { affected: 0 }
          state.leases.set(existing.orgId, {
            ...existing,
            ...(setPatch as Partial<CdrOrgIngestLease>),
          })
          return { affected: 1 }
        }
        return { affected: 0 }
      }),
    }
    return qb
  }

  const ds = {
    getRepository,
    createQueryBuilder,
    transaction: vi.fn((fn: (m: unknown) => Promise<unknown>) =>
      runSerializedTx(async () => {
        const res = await fn({ getRepository, createQueryBuilder })
        if (
          res != null &&
          typeof res === 'object' &&
          (res as { ok?: unknown }).ok === false &&
          (res as { reason?: unknown }).reason === 'concurrency-cap'
        ) {
          opts.onCapSkip?.()
        }
        return res
      }),
    ),
  } as unknown as DataSource

  return { ds, state }
}

function makeConnection(orgId: number, slug: string): OrgEhrConnection {
  const org = {
    id: orgId,
    slug,
    ehrSystem: 'suno',
    ehrPracticeId: `prac-${orgId}`,
  } as unknown as Org
  return {
    id: orgId * 10,
    orgId,
    org,
    autoSyncEnabled: true,
    autoSyncPausedAt: null,
    autoSyncPauseReason: null,
    lastTestStatus: 'success',
    pendingFileImportAt: null,
    pendingFullResyncAt: null,
    billingIdsRemappedAt: new Date('2026-08-01T00:00:00.000Z'),
  } as unknown as OrgEhrConnection
}

describe('visit-window weekday catch-up sequence through real tick (FLO247C-2)', () => {
  it('runs A and cap-skips B at 06:01 CT, marks A already-caught-up and runs B at 06:06 CT, runs neither at 06:11 CT, and skips catch-up on Saturday', async () => {
    // CST (UTC-6): Tuesday 2026-12-01 and Saturday 2026-12-05
    const tTue0601 = new Date('2026-12-01T12:01:00.000Z') // Tue 06:01 CT
    const tTue0606 = new Date('2026-12-01T12:06:00.000Z') // Tue 06:06 CT
    const tTue0611 = new Date('2026-12-01T12:11:00.000Z') // Tue 06:11 CT
    const tSat0601 = new Date('2026-12-05T12:01:00.000Z') // Sat 06:01 CT

    const connA = makeConnection(101, 'practice-a')
    const connB = makeConnection(102, 'practice-b')

    // Afternoon visits on Tuesday and Saturday: inside Tier 1 (<=24h) at 06:01-06:11 CT,
    // outside Tier 2 (±2h). A's earlier visit (13:00 CT) deterministically orders A ahead of B (14:00 CT).
    const visits: StoredVisit[] = [
      {
        orgId: 101,
        scheduledAt: new Date('2026-12-01T19:00:00.000Z'), // Tue 13:00 CT
        scheduledEndAt: new Date('2026-12-01T20:00:00.000Z'),
        status: 'confirmed',
        deactivatedAt: null,
        defaultDurationSeconds: 3600,
      },
      {
        orgId: 102,
        scheduledAt: new Date('2026-12-01T20:00:00.000Z'), // Tue 14:00 CT
        scheduledEndAt: new Date('2026-12-01T21:00:00.000Z'),
        status: 'confirmed',
        deactivatedAt: null,
        defaultDurationSeconds: 3600,
      },
      {
        orgId: 101,
        scheduledAt: new Date('2026-12-05T19:00:00.000Z'), // Sat 13:00 CT
        scheduledEndAt: new Date('2026-12-05T20:00:00.000Z'),
        status: 'confirmed',
        deactivatedAt: null,
        defaultDurationSeconds: 3600,
      },
      {
        orgId: 102,
        scheduledAt: new Date('2026-12-05T20:00:00.000Z'), // Sat 14:00 CT
        scheduledEndAt: new Date('2026-12-05T21:00:00.000Z'),
        status: 'confirmed',
        deactivatedAt: null,
        defaultDurationSeconds: 3600,
      },
    ]

    let resolveBCapSkipped!: () => void
    const bCapSkippedAt0601 = new Promise<void>((resolve) => {
      resolveBCapSkipped = resolve
    })

    const { ds, state } = createStatefulVisitWindowDs({
      connections: [connA, connB],
      visits,
      onCapSkip: () => resolveBCapSkipped(),
    })

    let currentNow = tTue0601
    const nowFn = () => currentNow
    const caps = { maxConcurrent: 2, maxConcurrentHeavy: 1 }

    // External non-visit-window holder occupies 1 of 2 cap slots during the 06:01 tick,
    // leaving 1 free slot so Practice A acquires slot 2/2 and Practice B hits concurrency-cap.
    const externalAcq = await acquireOrgIngestLease(ds, {
      orgId: 999,
      holder: 'cdr-harvest-external-slot',
      class: 'incremental',
      countTowardCap: true,
      caps,
      now: tTue0601,
      leaseMs: 600_000,
    })
    expect(externalAcq).toEqual({ ok: true, tookOverStale: false })

    let runSeq = 0
    const harvestedOrgs: Array<{ orgId: number; sourceRef: string; atIso: string }> = []
    const harvestService = {
      runHarvest: vi.fn(
        async (
          orgId: number,
          _actor: null,
          opts: { sourceRef: string; now?: () => Date },
        ): Promise<{ runSlug: string }> => {
          const startedAt = opts.now?.() ?? nowFn()
          if (orgId === 101 && startedAt.getTime() === tTue0601.getTime()) {
            // Keep Practice A's lease held until worker 2's acquire for Practice B returns concurrency-cap
            await bCapSkippedAt0601
          }
          runSeq++
          const runSlug = `run-catchup-${runSeq}`
          state.runs.push({
            id: `run-id-${runSeq}`,
            slug: runSlug,
            orgId,
            sourceRef: opts.sourceRef,
            status: 'succeeded',
            startedAt,
            updatedAt: startedAt,
            finishedAt: startedAt,
            recordsSeen: 4,
            recordsWritten: 4,
            errorsSummary: null,
          })
          harvestedOrgs.push({ orgId, sourceRef: opts.sourceRef, atIso: startedAt.toISOString() })
          return { runSlug }
        },
      ),
    } as unknown as CdrHarvestService

    const platformSettings = {
      getVisitWindowRefreshEnabled: vi.fn(async () => true),
      getScheduledHarvestCaps: vi.fn(async () => caps),
    } as unknown as PlatformSettingsService

    const runTickAt = (at: Date, holderId: string) => {
      currentNow = at
      return runVisitWindowRefreshTick({
        dataSource: ds,
        encryptedFields: {} as EncryptedFieldService,
        platformSettings,
        createHarvestService: () => harvestService,
        now: nowFn,
        holderId,
      })
    }

    // 1) Weekday 06:01 CT: Practice A runs catch-up; Practice B is cap-skipped
    const tick0601 = await runTickAt(tTue0601, 'cdr-visit-window-tue-0601')
    expect(tick0601.due).toBe(2)
    expect(tick0601.results).toEqual([
      expect.objectContaining({
        orgId: 101,
        orgSlug: 'practice-a',
        status: 'succeeded',
        trigger: 'catch_up',
        sourceRef: VISIT_WINDOW_CATCH_UP_SOURCE_REF,
      }),
      expect.objectContaining({
        orgId: 102,
        orgSlug: 'practice-b',
        status: 'skipped',
        skipReason: 'concurrency-cap',
        trigger: 'catch_up',
        sourceRef: VISIT_WINDOW_CATCH_UP_SOURCE_REF,
      }),
    ])
    expect(state.runs.map((r) => r.orgId)).toEqual([101])

    // 2) Weekday 06:06 CT: Practice A is already-caught-up; Practice B runs catch-up
    const tick0606 = await runTickAt(tTue0606, 'cdr-visit-window-tue-0606')
    expect(tick0606.due).toBe(2)
    expect(tick0606.results).toEqual([
      expect.objectContaining({
        orgId: 101,
        orgSlug: 'practice-a',
        status: 'skipped',
        skipReason: 'already-caught-up',
        trigger: 'catch_up',
        sourceRef: VISIT_WINDOW_CATCH_UP_SOURCE_REF,
      }),
      expect.objectContaining({
        orgId: 102,
        orgSlug: 'practice-b',
        status: 'succeeded',
        trigger: 'catch_up',
        sourceRef: VISIT_WINDOW_CATCH_UP_SOURCE_REF,
      }),
    ])
    expect(state.runs.map((r) => r.orgId)).toEqual([101, 102])

    // 3) Weekday 06:11 CT: catch-up window closed; neither runs
    const tick0611 = await runTickAt(tTue0611, 'cdr-visit-window-tue-0611')
    expect(tick0611.due).toBe(0)
    expect(tick0611.results).toEqual([])
    expect(tick0611.counts.orgsRun).toBe(0)

    // 4) Saturday 06:01 CT: weekend — no catch-up even with fresh afternoon visits and no Saturday runs
    const tickSat0601 = await runTickAt(tSat0601, 'cdr-visit-window-sat-0601')
    expect(tickSat0601.due).toBe(0)
    expect(tickSat0601.results).toEqual([])
    expect(tickSat0601.counts.orgsRun).toBe(0)

    // Total real harvests across all four ticks: exactly A at 06:01 CT and B at 06:06 CT
    expect(harvestedOrgs).toEqual([
      {
        orgId: 101,
        sourceRef: VISIT_WINDOW_CATCH_UP_SOURCE_REF,
        atIso: tTue0601.toISOString(),
      },
      {
        orgId: 102,
        sourceRef: VISIT_WINDOW_CATCH_UP_SOURCE_REF,
        atIso: tTue0606.toISOString(),
      },
    ])
  })
})
