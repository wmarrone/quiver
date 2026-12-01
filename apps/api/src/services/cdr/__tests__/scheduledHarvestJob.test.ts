import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { DataSource } from 'typeorm'
import { CDR_AUDIT_ACTIONS } from '../../../audit/cdrAuditActions'
import { CdrIngestAcquireLatch } from '../../../entities/CdrIngestAcquireLatch'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { CdrInboundFile } from '../../../entities/CdrInboundFile'
import { Org } from '../../../entities/Org'
import { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import { appendAuditEvent } from '../../audit/AuditLogWriter'
import {
  runScheduledHarvestTick,
  shouldClearPendingFileImport,
  shouldClearPendingFullResync,
  SCHEDULED_FAILURE_PAUSE_THRESHOLD,
} from '../scheduledHarvestJob'
import { SCHEDULED_INCREMENTAL_SOURCE_REF } from '../staleIngestRuns'
import { OrgIngestBusyError } from '../ingestRunRegistry'
import {
  acquireOrgIngestLease,
  LostOrgIngestLeaseError,
  releaseOrgIngestLease,
  renewOrgIngestLease,
} from '../orgIngestLease'
import type * as OrgIngestLeaseModule from '../orgIngestLease'
import type { CdrHarvestService } from '../CdrHarvestService'
import type { PlatformSettingsService } from '../../platformSettings/PlatformSettingsService'
import { tryCreateHarvestSplitGet } from '../sunoSplit/createHarvestSplitGet'

vi.mock('../sunoSplit/createHarvestSplitGet', () => ({
  tryCreateHarvestSplitGet: vi.fn(() => ({
    getObjectStreamByKey: async () => {
      throw new Error('split Get not used in scheduledHarvestJob tests')
    },
  })),
}))

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../orgIngestLease', async (importOriginal) => {
  const actual = await importOriginal<typeof OrgIngestLeaseModule>()
  return {
    ...actual,
    acquireOrgIngestLease: vi.fn(),
    releaseOrgIngestLease: vi.fn().mockResolvedValue(undefined),
    renewOrgIngestLease: vi.fn().mockResolvedValue(undefined),
  }
})

const mockedAcquire = vi.mocked(acquireOrgIngestLease)
const mockedRelease = vi.mocked(releaseOrgIngestLease)
const mockedRenew = vi.mocked(renewOrgIngestLease)
const mockedAppendAudit = vi.mocked(appendAuditEvent)

function settings(caps = { maxConcurrent: 2, maxConcurrentHeavy: 1 }): PlatformSettingsService {
  return {
    getAutoSyncIntervalMinutes: async () => 240,
    getScheduledHarvestCaps: async () => caps,
  } as PlatformSettingsService
}

describe('shouldClearPendingFullResync', () => {
  it('clears when succeeded/partial and a dual-write kind finished', () => {
    expect(shouldClearPendingFullResync('succeeded', ['clinic', 'patient'])).toBe(true)
    expect(shouldClearPendingFullResync('partial', ['clinic', 'visit'])).toBe(true)
    expect(shouldClearPendingFullResync('partial', ['clinic', 'line_item'])).toBe(true)
    expect(shouldClearPendingFullResync('partial', ['clinic', 'ehr_user'])).toBe(false)
    expect(shouldClearPendingFullResync('partial', ['clinic', 'patient_policy', 'device'])).toBe(
      false,
    )
    expect(shouldClearPendingFullResync('failed', ['patient'])).toBe(false)
    expect(shouldClearPendingFullResync('interrupted', ['patient'])).toBe(false)
  })
})

describe('shouldClearPendingFileImport', () => {
  const honorOnce = { feed_drain: { skipResidual: false } }

  it('clears only on remaining 0 and explicit skipResidual false', () => {
    expect(
      shouldClearPendingFileImport({
        remaining: 0,
        status: 'succeeded',
        errorsSummary: honorOnce,
      }),
    ).toBe(true)
    expect(
      shouldClearPendingFileImport({
        remaining: 0,
        status: 'partial',
        errorsSummary: honorOnce,
      }),
    ).toBe(true)
  })

  it('retains when remaining > 0, skipResidual is true, feed_drain is missing, or the tick failed', () => {
    expect(
      shouldClearPendingFileImport({
        remaining: 1,
        status: 'succeeded',
        errorsSummary: honorOnce,
      }),
    ).toBe(false)
    expect(
      shouldClearPendingFileImport({
        remaining: 0,
        status: 'succeeded',
        errorsSummary: { feed_drain: { skipResidual: true } },
      }),
    ).toBe(false)
    expect(
      shouldClearPendingFileImport({
        remaining: 0,
        status: 'succeeded',
        errorsSummary: { kinds_succeeded: ['patient'] },
      }),
    ).toBe(false)
    expect(
      shouldClearPendingFileImport({ remaining: 0, status: 'succeeded', errorsSummary: undefined }),
    ).toBe(false)
    expect(
      shouldClearPendingFileImport({
        remaining: 0,
        status: 'interrupted',
        errorsSummary: honorOnce,
      }),
    ).toBe(false)
    expect(
      shouldClearPendingFileImport({ remaining: 0, status: 'failed', errorsSummary: honorOnce }),
    ).toBe(false)
  })
})

describe('runScheduledHarvestTick', () => {
  const now = new Date('2026-08-23T18:00:00.000Z')

  beforeEach(() => {
    mockedAcquire.mockReset()
    mockedRelease.mockReset().mockResolvedValue(undefined)
    mockedRenew.mockReset().mockResolvedValue(undefined)
    mockedAppendAudit.mockReset().mockResolvedValue(undefined)
    mockedAcquire.mockResolvedValue({ ok: true, tookOverStale: false })
  })

  function buildTickDs(opts: {
    connections: Array<Partial<Omit<OrgEhrConnection, 'org'>> & { org: Partial<Org> }>
    runBySlug?: Partial<CdrIngestionRun>
  }) {
    const connUpdate = vi.fn().mockResolvedValue({ affected: 1 })
    const connections = opts.connections.map((c, i) => {
      const org = Object.assign(new Org(), {
        id: c.org.id ?? i + 1,
        slug: c.org.slug ?? 'practice',
        ehrSystem: c.org.ehrSystem ?? 1,
        ehrPracticeId: c.org.ehrPracticeId ?? 'p1',
      })
      return Object.assign(new OrgEhrConnection(), {
        id: 10 + i,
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

    const inboundQb = {
      innerJoin: vi.fn().mockReturnThis(),
      innerJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getCount: vi.fn().mockResolvedValue(0),
      getMany: vi.fn().mockResolvedValue([]),
    }
    const latchRow: {
      id: number
      scheduledPriorityHolder: string | null
      scheduledPriorityExpiresAt: Date | null
    } = {
      id: 1,
      scheduledPriorityHolder: null,
      scheduledPriorityExpiresAt: null,
    }
    const latchRepo = {
      findOne: vi.fn(async () => ({ ...latchRow })),
      update: vi.fn(
        async (
          where: { id: number; scheduledPriorityHolder?: string },
          patch: Partial<typeof latchRow>,
        ) => {
          if (
            where.scheduledPriorityHolder != null &&
            where.scheduledPriorityHolder !== latchRow.scheduledPriorityHolder
          ) {
            return { affected: 0 }
          }
          Object.assign(latchRow, patch)
          return { affected: 1 }
        },
      ),
    }

    const getRepository = (entity: unknown) => {
      if (entity === CdrIngestAcquireLatch) {
        return latchRepo
      }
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
        }
      }
      if (entity === CdrInboundFile) {
        return {
          createQueryBuilder: () => inboundQb,
        }
      }
      return {
        count: vi.fn().mockResolvedValue(0),
        findOne: vi.fn().mockResolvedValue(null),
      }
    }
    const ds = {
      getRepository,
      transaction: async (fn: (m: { getRepository: typeof getRepository }) => Promise<unknown>) =>
        fn({ getRepository }),
    } as unknown as DataSource

    return { ds, connUpdate, runUpdate, connections, inboundQb, latchRow, latchRepo }
  }

  function tick(
    ds: DataSource,
    harvest: CdrHarvestService,
    extra: { holderId?: string; orgId?: number; orgSlug?: string; dryRun?: boolean } = {},
  ) {
    return runScheduledHarvestTick(
      {
        dataSource: ds,
        encryptedFields: {} as never,
        platformSettings: settings(),
        createHarvestService: () => harvest,
        now: () => now,
        holderId: extra.holderId ?? 'tick-1',
      },
      { dryRun: extra.dryRun, orgId: extra.orgId, orgSlug: extra.orgSlug },
    )
  }

  it('harvests two due incrementals in one tick', async () => {
    const { ds } = buildTickDs({
      connections: [{ org: { id: 1, slug: 'a' } }, { org: { id: 2, slug: 'b' } }],
    })
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    let started = 0
    const harvest = {
      runHarvest: vi.fn(async (orgId: number) => {
        started += 1
        if (started === 1) await firstGate
        return { runSlug: `run-${orgId}` }
      }),
    } as unknown as CdrHarvestService

    const pending = tick(ds, harvest)
    await vi.waitFor(() => expect(harvest.runHarvest).toHaveBeenCalledTimes(2))
    releaseFirst()
    const result = await pending
    expect(result.results.map((row) => row.orgSlug).sort()).toEqual(['a', 'b'])
    expect(result.results.every((row) => row.status === 'succeeded')).toBe(true)
  })

  it('a failed lease release does not fail the tick or drop a sibling harvest', async () => {
    const { ds } = buildTickDs({
      connections: [{ org: { id: 1, slug: 'a' } }, { org: { id: 2, slug: 'b' } }],
    })
    mockedRelease.mockImplementation(async (_ds, orgId) => {
      if (orgId === 1) throw new Error('lease delete failed')
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-x' }),
    } as unknown as CdrHarvestService
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = await tick(ds, harvest)
    expect(result.results.map((row) => row.orgSlug).sort()).toEqual(['a', 'b'])
    expect(result.results.every((row) => row.status === 'succeeded')).toBe(true)
    expect(err.mock.calls.flat().join('\n')).toContain('lease-release-failed')
    expect(err.mock.calls.flat().join('\n')).not.toContain('status=failed')
    err.mockRestore()
  })

  it('a rejecting org result does not fail the tick or drop a sibling harvest', async () => {
    const { ds, connUpdate, connections } = buildTickDs({
      connections: [{ org: { id: 1, slug: 'a' } }, { org: { id: 2, slug: 'b' } }],
    })
    connUpdate.mockImplementation(async (id: number) => {
      if (id === connections[0]!.id) throw new Error('outcome write failed')
      return { affected: 1 }
    })
    const harvest = {
      runHarvest: vi.fn(async (orgId: number) => {
        if (orgId === 1) throw new Error('suno down')
        return { runSlug: 'run-b' }
      }),
    } as unknown as CdrHarvestService
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = await tick(ds, harvest)
    expect(result.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ orgSlug: 'a', status: 'failed', error: 'outcome write failed' }),
        expect.objectContaining({ orgSlug: 'b', status: 'succeeded' }),
      ]),
    )
    err.mockRestore()
  })

  it('harvests B while A is already leased', async () => {
    const { ds } = buildTickDs({
      connections: [{ org: { id: 1, slug: 'a' } }, { org: { id: 2, slug: 'b' } }],
    })
    mockedAcquire.mockImplementation(async (_ds, opts) => {
      if (opts.orgId === 1) return { ok: false, reason: 'already-running' }
      return { ok: true, tookOverStale: false }
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-b' }),
    } as unknown as CdrHarvestService

    const result = await tick(ds, harvest)
    expect(harvest.runHarvest).toHaveBeenCalledTimes(1)
    expect(harvest.runHarvest).toHaveBeenCalledWith(
      2,
      null,
      expect.objectContaining({
        leaseHeldByCaller: true,
      }),
    )
    expect(result.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ orgSlug: 'a', status: 'skipped', skipReason: 'already-running' }),
        expect.objectContaining({ orgSlug: 'b', status: 'succeeded' }),
      ]),
    )
  })

  it('skips concurrency-cap without incrementing the failure streak', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [{ org: { id: 1, slug: 'a' } }, { org: { id: 2, slug: 'b' } }],
    })
    mockedAcquire.mockImplementation(async (_ds, opts) => {
      if (opts.orgId === 2) return { ok: false, reason: 'concurrency-cap' }
      return { ok: true, tookOverStale: false }
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-a' }),
    } as unknown as CdrHarvestService
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = await tick(ds, harvest)
    expect(result.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ orgSlug: 'b', status: 'skipped', skipReason: 'concurrency-cap' }),
      ]),
    )
    expect(connUpdate).toHaveBeenCalledTimes(1)
    expect(log.mock.calls.flat().join('\n')).toContain('status=skipped skip=concurrency-cap')
    expect(log.mock.calls.flat().join('\n')).not.toContain('tick-all-skipped')
    expect(err.mock.calls.flat().join('\n')).not.toContain('status=failed')
    log.mockRestore()
    err.mockRestore()
  })

  it('acquires incrementals before the queued wave; queued takes an incremental lease', async () => {
    const { ds } = buildTickDs({
      connections: [
        {
          org: { id: 8, slug: 'queued-org' },
          pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
        },
        { org: { id: 5, slug: 'inc-org' } },
      ],
    })
    const acquireOrder: string[] = []
    mockedAcquire.mockImplementation(async (_ds, opts) => {
      acquireOrder.push(`${opts.orgId}:${opts.class}`)
      return { ok: true, tookOverStale: false }
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-inc' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    expect(acquireOrder[0]).toBe('5:incremental')
    expect(acquireOrder[1]).toBe('8:incremental')
    expect(harvest.runHarvest).toHaveBeenCalledTimes(2)
    expect(harvest.runHarvest).toHaveBeenCalledWith(
      8,
      null,
      expect.objectContaining({ mode: 'incremental', sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF }),
    )
  })

  it('queued flag does not take a full lease so heavy-cap does not skip it', async () => {
    const { ds } = buildTickDs({
      connections: [
        { org: { id: 5, slug: 'inc-org' } },
        {
          org: { id: 8, slug: 'queued-org' },
          pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
        },
      ],
    })
    mockedAcquire.mockImplementation(async (_ds, opts) => {
      if (opts.class === 'full') return { ok: false, reason: 'heavy-cap' }
      return { ok: true, tookOverStale: false }
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-inc' }),
    } as unknown as CdrHarvestService

    const result = await tick(ds, harvest)
    expect(harvest.runHarvest).toHaveBeenCalledWith(
      5,
      null,
      expect.objectContaining({
        mode: 'incremental',
        leaseHeldByCaller: true,
        importPendingFeedFiles: true,
      }),
    )
    expect(harvest.runHarvest).toHaveBeenCalledWith(
      8,
      null,
      expect.objectContaining({ mode: 'incremental', sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF }),
    )
    expect(result.results).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ orgSlug: 'queued-org', skipReason: 'heavy-cap' }),
      ]),
    )
  })

  it('first-night feed takes lease class full while mode stays incremental', async () => {
    const { ds, inboundQb } = buildTickDs({
      connections: [{ org: { id: 9, slug: 'first-night', ehrPracticeId: '1663' } }],
    })
    inboundQb.getCount.mockResolvedValue(1)
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-fn' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    expect(mockedAcquire).toHaveBeenCalledWith(
      ds,
      expect.objectContaining({ orgId: 9, class: 'full' }),
    )
    expect(harvest.runHarvest).toHaveBeenCalledWith(
      9,
      null,
      expect.objectContaining({
        mode: 'incremental',
        sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
        importPendingFeedFiles: true,
      }),
    )
  })

  it('in-progress feed keeps lease class full after the gate stamp is set', async () => {
    const { ds, inboundQb } = buildTickDs({
      connections: [
        {
          org: { id: 11, slug: 'still-importing', ehrPracticeId: '1663' },
          patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z'),
        },
      ],
    })
    inboundQb.getCount.mockResolvedValue(1)
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-imp' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    expect(mockedAcquire).toHaveBeenCalledWith(
      ds,
      expect.objectContaining({ orgId: 11, class: 'full' }),
    )
    expect(harvest.runHarvest).toHaveBeenCalledWith(
      11,
      null,
      expect.objectContaining({ mode: 'incremental' }),
    )
  })

  it('gate set and no feed candidates uses incremental lease class', async () => {
    const { ds, inboundQb } = buildTickDs({
      connections: [
        {
          org: { id: 12, slug: 'caught-up', ehrPracticeId: '1663' },
          patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z'),
        },
      ],
    })
    inboundQb.getCount.mockResolvedValue(0)
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-inc' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    expect(mockedAcquire).toHaveBeenCalledWith(
      ds,
      expect.objectContaining({ orgId: 12, class: 'incremental' }),
    )
  })

  it('logs a loud skip when split Get is unavailable and still harvests API', async () => {
    vi.mocked(tryCreateHarvestSplitGet).mockReturnValueOnce(undefined)
    const { ds } = buildTickDs({
      connections: [{ org: { id: 13, slug: 'no-relay', ehrPracticeId: '1663' } }],
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-api' }),
    } as unknown as CdrHarvestService
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})

    await tick(ds, harvest)
    expect(err).toHaveBeenCalledWith(expect.stringContaining('skip=feed-split-get-unavailable'))
    expect(harvest.runHarvest).toHaveBeenCalledWith(
      13,
      null,
      expect.objectContaining({
        importPendingFeedFiles: true,
        splitGet: undefined,
      }),
    )
    err.mockRestore()
  })

  it('lost-lease abort does not increment the failure streak or log status=failed', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [{ org: { id: 5, slug: 'lost-org' } }],
    })
    const harvest = {
      runHarvest: vi.fn().mockRejectedValue(new LostOrgIngestLeaseError(5, 'tick-1')),
    } as unknown as CdrHarvestService
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = await tick(ds, harvest)
    expect(result.results[0]).toMatchObject({
      status: 'interrupted',
      skipReason: 'lost_lease',
    })
    expect(connUpdate).not.toHaveBeenCalled()
    expect(log.mock.calls.flat().join('\n')).toContain('status=interrupted skip=lost_lease')
    expect(err.mock.calls.flat().join('\n')).not.toContain('status=failed')
    log.mockRestore()
    err.mockRestore()
  })

  it('dry-run lists due orgs and writes nothing: no leases, no sweeper, no harvest', async () => {
    const { ds, runUpdate, connUpdate } = buildTickDs({
      connections: [{ org: { id: 7, slug: 'due-org' } }],
    })
    const harvest = { runHarvest: vi.fn() } as unknown as CdrHarvestService
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})

    const result = await tick(ds, harvest, { dryRun: true, holderId: 'tick-dry' })

    expect(result.results).toEqual([
      { orgId: 7, orgSlug: 'due-org', status: 'skipped', skipReason: 'dry-run' },
    ])
    expect(result.holder).toBeNull()
    expect(harvest.runHarvest).not.toHaveBeenCalled()
    expect(mockedAcquire).not.toHaveBeenCalled()
    expect(mockedRelease).not.toHaveBeenCalled()
    expect(runUpdate).not.toHaveBeenCalled()
    expect(connUpdate).not.toHaveBeenCalled()
    expect(mockedAppendAudit).not.toHaveBeenCalled()
    expect(log.mock.calls.flat().join('\n')).not.toContain('tick-all-skipped')
    log.mockRestore()
  })

  it('audits tick start and a succeeded org terminal without PHI keys', async () => {
    const { ds } = buildTickDs({
      connections: [{ org: { id: 5, slug: 'due-org' } }],
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-1' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)

    expect(mockedAppendAudit).toHaveBeenCalledWith(
      ds,
      expect.objectContaining({
        action: CDR_AUDIT_ACTIONS.scheduledHarvest.tickStart,
        actorUserId: null,
        actorOrgId: 1,
        effectiveOrgId: 1,
        resourceType: 'cdr_scheduled_harvest',
        resourceId: 1,
        details: expect.objectContaining({ holder: 'tick-1', dueOrgCount: 1 }),
      }),
    )
    expect(mockedAppendAudit).toHaveBeenCalledWith(
      ds,
      expect.objectContaining({
        action: CDR_AUDIT_ACTIONS.scheduledHarvest.orgTerminal,
        actorUserId: null,
        actorOrgId: 1,
        effectiveOrgId: 5,
        resourceType: 'org',
        resourceId: 5,
        details: expect.objectContaining({
          orgSlug: 'due-org',
          status: 'succeeded',
          sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
          runSlug: 'run-1',
        }),
      }),
    )
    const terminal = mockedAppendAudit.mock.calls.find(
      ([, event]) =>
        (event as { action?: string }).action === CDR_AUDIT_ACTIONS.scheduledHarvest.orgTerminal,
    )
    expect(terminal).toBeDefined()
    const details = (terminal![1] as { details: Record<string, unknown> }).details
    expect(Object.keys(details).sort()).toEqual(['orgSlug', 'runSlug', 'sourceRef', 'status'])
    expect(JSON.stringify(details)).not.toMatch(/token|bearer|patient|payload/i)
  })

  it('audits a skipped org terminal and does not treat skip as failed', async () => {
    const { ds } = buildTickDs({
      connections: [{ org: { id: 5, slug: 'due-org' } }],
    })
    mockedAcquire.mockResolvedValue({ ok: false, reason: 'concurrency-cap' })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-1' }),
    } as unknown as CdrHarvestService
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = await tick(ds, harvest)
    expect(result.results).toEqual([
      expect.objectContaining({
        orgSlug: 'due-org',
        status: 'skipped',
        skipReason: 'concurrency-cap',
      }),
    ])
    expect(harvest.runHarvest).not.toHaveBeenCalled()
    expect(mockedAppendAudit).toHaveBeenCalledWith(
      ds,
      expect.objectContaining({
        action: CDR_AUDIT_ACTIONS.scheduledHarvest.orgTerminal,
        effectiveOrgId: 5,
        details: expect.objectContaining({
          orgSlug: 'due-org',
          status: 'skipped',
          skipReason: 'concurrency-cap',
          sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
        }),
      }),
    )
    const terminal = mockedAppendAudit.mock.calls.find(
      ([, event]) =>
        (event as { action?: string }).action === CDR_AUDIT_ACTIONS.scheduledHarvest.orgTerminal,
    )
    expect(terminal).toBeDefined()
    const details = (terminal![1] as { details: Record<string, unknown> }).details
    expect(Object.keys(details).sort()).toEqual(['orgSlug', 'skipReason', 'sourceRef', 'status'])
    expect(err.mock.calls.flat().join('\n')).not.toContain('status=failed')
    err.mockRestore()
  })

  it('aborts harvest when tick-start audit fails', async () => {
    const { ds } = buildTickDs({
      connections: [{ org: { id: 5, slug: 'due-org' } }],
    })
    mockedAppendAudit.mockRejectedValueOnce(new Error('audit insert failed'))
    const harvest = { runHarvest: vi.fn() } as unknown as CdrHarvestService

    await expect(tick(ds, harvest)).rejects.toThrow('audit insert failed')
    expect(harvest.runHarvest).not.toHaveBeenCalled()
  })

  it('logs tick-all-skipped when every due org is cap/busy skipped', async () => {
    const { ds } = buildTickDs({
      connections: [{ org: { id: 1, slug: 'a' } }, { org: { id: 2, slug: 'b' } }],
    })
    mockedAcquire.mockResolvedValue({ ok: false, reason: 'concurrency-cap' })
    const harvest = {
      runHarvest: vi.fn(),
    } as unknown as CdrHarvestService
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = await tick(ds, harvest)
    expect(result.results.every((row) => row.status === 'skipped')).toBe(true)
    expect(harvest.runHarvest).not.toHaveBeenCalled()
    expect(log.mock.calls.flat().join('\n')).toContain('tick-all-skipped due=2 harvested=0')
    expect(err.mock.calls.flat().join('\n')).not.toContain('status=failed')
    log.mockRestore()
    err.mockRestore()
  })

  it('awaits incremental harvest and advances lastScheduledSuccessAt on success', async () => {
    const { ds, connUpdate, connections } = buildTickDs({
      connections: [{ org: { id: 5, slug: 'due-org' } }],
      runBySlug: {
        status: 'succeeded',
        slug: 'run-1',
        recordsSeen: 2,
        recordsWritten: 2,
        errorsSummary: { kinds_succeeded: ['clinic', 'patient'] },
      },
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-1' }),
    } as unknown as CdrHarvestService

    const result = await tick(ds, harvest)

    expect(harvest.runHarvest).toHaveBeenCalledWith(
      5,
      null,
      expect.objectContaining({
        mode: 'incremental',
        sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
        awaitCompletion: true,
        leaseHeldByCaller: true,
        importPendingFeedFiles: true,
        onHeartbeat: expect.any(Function),
      }),
    )
    expect(result.results[0]?.status).toBe('succeeded')
    expect(connections[0]!.lastScheduledSuccessAt).toEqual(now)
    expect(connections[0]!.scheduledFailureStreak).toBe(0)
    expect(mockedRelease).toHaveBeenCalledWith(ds, 5, 'tick-1')

    expect(connUpdate).toHaveBeenCalledTimes(1)
    const [id, patch] = connUpdate.mock.calls[0] as [number, Record<string, unknown>]
    expect(id).toBe(connections[0]!.id)
    expect(Object.keys(patch).sort()).toEqual([
      'autoSyncPauseReason',
      'autoSyncPausedAt',
      'lastScheduledFinishedAt',
      'lastScheduledSuccessAt',
      'pendingFullResyncAt',
      'scheduledFailureStreak',
    ])
    expect(patch.pendingFullResyncAt).toBeNull()
  })

  it('queued flag runs watermarked incremental, not full lease or suno-scheduled-full', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [
        {
          org: { id: 8, slug: 'queued-org' },
          lastScheduledSuccessAt: new Date('2026-08-23T17:50:00.000Z'),
          pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
        },
      ],
      runBySlug: {
        status: 'succeeded',
        slug: 'run-queued',
        errorsSummary: { kinds_succeeded: ['clinic', 'patient', 'patient_policy'] },
      },
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-queued' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)

    expect(mockedAcquire).toHaveBeenCalledWith(
      ds,
      expect.objectContaining({ orgId: 8, class: 'incremental' }),
    )
    expect(harvest.runHarvest).toHaveBeenCalledWith(
      8,
      null,
      expect.objectContaining({
        mode: 'incremental',
        sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
        awaitCompletion: true,
        leaseHeldByCaller: true,
        importPendingFeedFiles: true,
        onHeartbeat: expect.any(Function),
      }),
    )
    const [, patch] = connUpdate.mock.calls[0] as [number, Record<string, unknown>]
    expect(patch.pendingFullResyncAt).toBeNull()
  })

  it('clears pendingFullResyncAt on partial when the patient kind finished', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [
        {
          org: { id: 8, slug: 'queued-org' },
          pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
        },
      ],
      runBySlug: {
        status: 'partial',
        slug: 'run-partial',
        errorsSummary: { kinds_succeeded: ['clinic', 'patient'], kind_errors: [{ kind: 'visit' }] },
      },
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-partial' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    const [, patch] = connUpdate.mock.calls[0] as [number, Record<string, unknown>]
    expect(patch.pendingFullResyncAt).toBeNull()
  })

  it('clears pendingFullResyncAt when visit harvested without patient', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [
        {
          org: { id: 8, slug: 'http-first' },
          pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
        },
      ],
      runBySlug: {
        status: 'succeeded',
        slug: 'run-visit',
        errorsSummary: { kinds_succeeded: ['clinic', 'visit'] },
      },
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-visit' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    const [, patch] = connUpdate.mock.calls[0] as [number, Record<string, unknown>]
    expect(patch.pendingFullResyncAt).toBeNull()
  })

  it('retains pendingFullResyncAt on skip-on-null when no dual-write kind succeeded', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [
        {
          org: { id: 8, slug: 'queued-org' },
          pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
        },
      ],
      runBySlug: {
        status: 'partial',
        slug: 'run-partial-mid',
        errorsSummary: {
          kinds_succeeded: ['clinic', 'ehr_user'],
          kind_errors: [{ kind: 'patient' }],
        },
      },
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-partial-mid' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    const [, patch] = connUpdate.mock.calls[0] as [number, Record<string, unknown>]
    expect(patch).not.toHaveProperty('pendingFullResyncAt')
  })

  it('retains pendingFullResyncAt on gated partial when dual-write kinds errored', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [
        {
          org: { id: 8, slug: 'queued-org' },
          pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
          patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z'),
        },
      ],
      runBySlug: {
        status: 'partial',
        slug: 'run-meta-only',
        errorsSummary: {
          kinds_succeeded: ['clinic', 'ehr_user', 'tag'],
          kind_errors: [{ kind: 'patient' }, { kind: 'visit' }, { kind: 'line_item' }],
        },
      },
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-meta-only' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    const [, patch] = connUpdate.mock.calls[0] as [number, Record<string, unknown>]
    expect(patch).not.toHaveProperty('pendingFullResyncAt')
  })

  it('retains pendingFullResyncAt when the scheduled full run fails', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [
        {
          org: { id: 8, slug: 'queued-org' },
          pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
        },
      ],
      runBySlug: { status: 'failed', slug: 'run-fail' },
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-fail' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    const [, patch] = connUpdate.mock.calls[0] as [number, Record<string, unknown>]
    expect(patch).not.toHaveProperty('pendingFullResyncAt')
  })

  it('failed scheduled run stays due and pauses after 3 failures', async () => {
    const { ds, connections } = buildTickDs({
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

    await tick(ds, harvest)
    expect(connections[0]!.lastScheduledSuccessAt).toBeNull()
    expect(connections[0]!.scheduledFailureStreak).toBe(SCHEDULED_FAILURE_PAUSE_THRESHOLD)
    expect(connections[0]!.autoSyncPausedAt).toEqual(now)
    expect(connections[0]!.autoSyncPauseReason).toBe('consecutive_failures')
  })

  it('skips org when harvest reports already-running mutex', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [{ org: { id: 5, slug: 'busy-org' } }],
    })
    const harvest = {
      runHarvest: vi.fn().mockRejectedValue(new OrgIngestBusyError(5)),
    } as unknown as CdrHarvestService

    const result = await tick(ds, harvest)
    expect(result.results[0]).toMatchObject({ status: 'skipped', skipReason: 'already-running' })
    expect(connUpdate).not.toHaveBeenCalled()
  })

  it('forced --org still honors the heavy cap', async () => {
    const { ds } = buildTickDs({
      connections: [
        {
          org: { id: 8, slug: 'queued-org' },
          pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
        },
      ],
    })
    mockedAcquire.mockResolvedValue({ ok: false, reason: 'heavy-cap' })
    const harvest = { runHarvest: vi.fn() } as unknown as CdrHarvestService

    const result = await tick(ds, harvest, { orgId: 8 })
    expect(harvest.runHarvest).not.toHaveBeenCalled()
    expect(result.results[0]).toMatchObject({ status: 'skipped', skipReason: 'heavy-cap' })
  })

  it('clears pendingFileImportAt when the walker ran and no candidates remain', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [
        {
          org: { id: 5, slug: 'files-org' },
          pendingFileImportAt: new Date('2026-08-23T17:55:00.000Z'),
        },
      ],
      runBySlug: {
        status: 'succeeded',
        recordsSeen: 1,
        recordsWritten: 1,
        errorsSummary: { feed_drain: { skipResidual: false } },
      },
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-files' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    expect(harvest.runHarvest).toHaveBeenCalledWith(
      5,
      null,
      expect.objectContaining({ drainUntilEmpty: true }),
    )
    expect(connUpdate).toHaveBeenCalledWith(
      10,
      expect.objectContaining({ pendingFileImportAt: null }),
    )
  })

  it('clears pendingFileImportAt when splitGet is missing and harvest wrote skipResidual false', async () => {
    vi.mocked(tryCreateHarvestSplitGet).mockReturnValueOnce(undefined)
    const { ds, connUpdate } = buildTickDs({
      connections: [
        {
          org: { id: 5, slug: 'no-relay-files' },
          pendingFileImportAt: new Date('2026-08-23T17:55:00.000Z'),
        },
      ],
      runBySlug: {
        status: 'succeeded',
        recordsSeen: 1,
        recordsWritten: 1,
        errorsSummary: {
          feed_drain: {
            drainUntilEmpty: true,
            remaining: 0,
            budgetStopped: false,
            skipResidual: false,
            walkerElapsedMs: 0,
          },
        },
      },
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-no-relay' }),
    } as unknown as CdrHarvestService
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})

    await tick(ds, harvest)
    expect(harvest.runHarvest).toHaveBeenCalledWith(
      5,
      null,
      expect.objectContaining({ drainUntilEmpty: true, splitGet: undefined }),
    )
    expect(connUpdate).toHaveBeenCalledWith(
      10,
      expect.objectContaining({ pendingFileImportAt: null }),
    )
    err.mockRestore()
  })

  it('does not pass drainUntilEmpty for --org / first-night without the stamp', async () => {
    const { ds } = buildTickDs({
      connections: [{ org: { id: 8, slug: 'first-night' } }],
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-forced' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest, { orgId: 8 })
    expect(harvest.runHarvest).toHaveBeenCalledWith(
      8,
      null,
      expect.objectContaining({ drainUntilEmpty: false }),
    )
  })

  it('retains pendingFileImportAt when remaining is 0 but feed_drain is missing', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [
        {
          org: { id: 5, slug: 'files-org' },
          pendingFileImportAt: new Date('2026-08-23T17:55:00.000Z'),
        },
      ],
      runBySlug: { status: 'succeeded', recordsSeen: 1, recordsWritten: 1 },
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-files' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    expect(connUpdate.mock.calls.some(([, patch]) => patch.pendingFileImportAt === null)).toBe(
      false,
    )
  })

  it('retains pendingFileImportAt when skipResidual is true even if remaining is 0', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [
        {
          org: { id: 5, slug: 'files-org' },
          pendingFileImportAt: new Date('2026-08-23T17:55:00.000Z'),
        },
      ],
      runBySlug: {
        status: 'succeeded',
        recordsSeen: 1,
        recordsWritten: 1,
        errorsSummary: { feed_drain: { skipResidual: true } },
      },
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-files' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    expect(connUpdate.mock.calls.some(([, patch]) => patch.pendingFileImportAt === null)).toBe(
      false,
    )
  })

  it('retains pendingFileImportAt when harvest throws', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [
        {
          org: { id: 5, slug: 'files-org' },
          pendingFileImportAt: new Date('2026-08-23T17:55:00.000Z'),
        },
      ],
    })
    const harvest = {
      runHarvest: vi.fn().mockRejectedValue(new Error('suno down')),
    } as unknown as CdrHarvestService
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})

    await tick(ds, harvest)
    expect(connUpdate.mock.calls.some(([, patch]) => patch.pendingFileImportAt === null)).toBe(
      false,
    )
    err.mockRestore()
  })

  it('retains pendingFileImportAt on interrupted lost-lease', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [
        {
          org: { id: 5, slug: 'files-org' },
          pendingFileImportAt: new Date('2026-08-23T17:55:00.000Z'),
        },
      ],
    })
    const harvest = {
      runHarvest: vi.fn().mockRejectedValue(new LostOrgIngestLeaseError(5, 'tick-1')),
    } as unknown as CdrHarvestService

    const result = await tick(ds, harvest)
    expect(result.results[0]).toMatchObject({ status: 'interrupted', skipReason: 'lost_lease' })
    expect(connUpdate.mock.calls.some(([, patch]) => patch.pendingFileImportAt === null)).toBe(
      false,
    )
  })

  it('retains pendingFileImportAt when only billing candidates remain and remap is null', async () => {
    const { ds, connUpdate, inboundQb } = buildTickDs({
      connections: [
        {
          org: { id: 5, slug: 'billing-org' },
          pendingFileImportAt: new Date('2026-08-23T17:55:00.000Z'),
          billingIdsRemappedAt: null,
        },
      ],
    })
    inboundQb.getMany.mockResolvedValue([
      {
        kind: 'line_item',
        status: 'ok',
        importStatus: null,
        slug: 'filebill001',
        drop: { status: 'ok', deliveryId: '2026_09_15_02_00_00' },
      },
    ])
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-billing' }),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    expect(connUpdate.mock.calls.some(([, patch]) => patch.pendingFileImportAt === null)).toBe(
      false,
    )
  })

  it('retains pendingFileImportAt on skip and does not clear pendingFullResyncAt by itself', async () => {
    const { ds, connUpdate } = buildTickDs({
      connections: [
        {
          org: { id: 5, slug: 'skip-org' },
          pendingFileImportAt: new Date('2026-08-23T17:55:00.000Z'),
          pendingFullResyncAt: new Date('2026-08-23T17:50:00.000Z'),
        },
      ],
    })
    const harvest = {
      runHarvest: vi.fn().mockRejectedValue(new OrgIngestBusyError(5)),
    } as unknown as CdrHarvestService

    const result = await tick(ds, harvest)
    expect(result.results[0]).toMatchObject({ status: 'skipped', skipReason: 'already-running' })
    expect(connUpdate).not.toHaveBeenCalled()
  })

  it('file-import-only org stays in the incremental wave', async () => {
    const { ds } = buildTickDs({
      connections: [
        { org: { id: 5, slug: 'inc-org' } },
        {
          org: { id: 8, slug: 'files-org' },
          pendingFileImportAt: new Date('2026-08-23T17:55:00.000Z'),
        },
        {
          org: { id: 9, slug: 'queued-org' },
          pendingFullResyncAt: new Date('2026-08-23T17:50:00.000Z'),
        },
      ],
    })
    let releaseInc!: () => void
    const incGate = new Promise<void>((resolve) => {
      releaseInc = resolve
    })
    const acquireOrder: string[] = []
    mockedAcquire.mockImplementation(async (_ds, opts) => {
      acquireOrder.push(`${opts.orgId}:${opts.class}`)
      if (opts.orgId === 5) await incGate
      return { ok: true, tookOverStale: false }
    })
    const harvest = {
      runHarvest: vi.fn().mockResolvedValue({ runSlug: 'run-inc' }),
    } as unknown as CdrHarvestService

    const pending = tick(ds, harvest)
    await vi.waitFor(() => {
      expect(acquireOrder).toContain('8:incremental')
    })
    expect(acquireOrder).toContain('5:incremental')
    expect(acquireOrder).not.toContain('9:incremental')
    releaseInc()
    await pending
    expect(acquireOrder.indexOf('8:incremental')).toBeLessThan(
      acquireOrder.indexOf('9:incremental'),
    )
    expect(harvest.runHarvest).toHaveBeenCalledTimes(3)
  })

  it('heartbeat hook renews the per-org lease', async () => {
    const { ds } = buildTickDs({
      connections: [{ org: { id: 5, slug: 'due-org' } }],
    })
    const harvest = {
      runHarvest: vi
        .fn()
        .mockImplementation(
          async (_orgId, _actor, options: { onHeartbeat: () => Promise<void> }) => {
            await options.onHeartbeat()
            return { runSlug: 'run-1' }
          },
        ),
    } as unknown as CdrHarvestService

    await tick(ds, harvest)
    expect(mockedRenew).toHaveBeenCalledWith(ds, 5, 'tick-1', { now })
  })
})
