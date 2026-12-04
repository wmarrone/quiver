import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { Not } from 'typeorm'
import { CdrIntakeFormAssignment } from '../../../../entities/CdrIntakeFormAssignment'
import {
  VISIT_DAY_INTAKE_SOURCE_REF,
  assertNoRunningIngestForOrg,
  hasLiveOrgIngestRun,
  orgIngestBlockingWhere,
} from '../../ingestRunRegistry'
import {
  SHORT_HEARTBEAT_SOURCE_REFS,
  interruptRunningIngestsForOrg,
  interruptRunningVisitDayIntakeForOrg,
} from '../../staleIngestRuns'
import { syncOrgIntakeSubmissions } from '../CdrIntakeImportService'
import { RETRY_UNLINKED_LOOKBACK_DAYS, retryUnlinkedCutoff } from '../intakePatientLinker'
import { runVisitWindowPullForOrg } from '../../visitWindow/visitWindowOrgPull'

describe('QVR-221 ingest pipeline & isolation unit tests (AC4, AC7, Bob items 2 & Plan R2 #3)', () => {
  it('shared live-org-ingest predicate excludes suno-visit-day-intake (Bob item 2)', async () => {
    const where = orgIngestBlockingWhere(42)
    expect(where).toEqual({
      orgId: 42,
      status: 'running',
      sourceRef: Not(VISIT_DAY_INTAKE_SOURCE_REF),
    })

    const countSpy = vi.fn().mockResolvedValue(0)
    const findOneSpy = vi.fn().mockResolvedValue(null)
    const ds = {
      getRepository: () => ({ count: countSpy, findOne: findOneSpy }),
    } as unknown as DataSource

    expect(await hasLiveOrgIngestRun(ds, 42)).toBe(false)
    expect(countSpy).toHaveBeenCalledWith({ where: orgIngestBlockingWhere(42) })

    await expect(assertNoRunningIngestForOrg(ds, 42)).resolves.toBeUndefined()
    expect(findOneSpy).toHaveBeenCalledWith({
      where: orgIngestBlockingWhere(42),
      select: { id: true },
    })
  })

  it('stale-run helpers include suno-visit-day-intake in 90s sweep and isolate per-org takeover', async () => {
    expect(SHORT_HEARTBEAT_SOURCE_REFS).toContain(VISIT_DAY_INTAKE_SOURCE_REF)

    const updateSpy = vi.fn().mockResolvedValue({ affected: 1 })
    const ds = { getRepository: () => ({ update: updateSpy }) } as unknown as DataSource
    const now = new Date('2026-11-10T12:00:00.000Z')

    await interruptRunningIngestsForOrg(ds, 7, { now })
    expect(updateSpy).toHaveBeenLastCalledWith(
      { orgId: 7, status: 'running', sourceRef: Not(VISIT_DAY_INTAKE_SOURCE_REF) },
      expect.objectContaining({ status: 'interrupted', finishedAt: now }),
    )

    await interruptRunningVisitDayIntakeForOrg(ds, 7, { now })
    expect(updateSpy).toHaveBeenLastCalledWith(
      { orgId: 7, status: 'running', sourceRef: VISIT_DAY_INTAKE_SOURCE_REF },
      expect.objectContaining({ status: 'interrupted', finishedAt: now }),
    )
  })

  it('makes ZERO Suno calls when org intake assignment is absent or deactivated (FLO221P-1, AC4)', async () => {
    const listSpy = vi.fn()
    const findOneSpy = vi.fn().mockResolvedValue(null)
    const ds = {
      getRepository: (entity: unknown) => {
        if (entity === CdrIntakeFormAssignment) return { findOne: findOneSpy }
        throw new Error('Should not query other tables when assignment is absent')
      },
    } as unknown as DataSource

    const res = await syncOrgIntakeSubmissions({
      dataSource: ds,
      orgId: 99,
      runId: '1',
      client: { listIntakeFormSubmissions: listSpy },
    })

    expect(res).toEqual({
      skipped: true,
      seen: 0,
      created: 0,
      unchanged: 0,
      skippedIncomplete: 0,
      patientsRelinked: 0,
      visitsRelinked: 0,
      driftDetected: false,
    })
    expect(listSpy).not.toHaveBeenCalled()
  })

  it('Lane A visitWindowOrgPull excludes intake_submission so Lane B is the sole visit-day intake path (Bob Plan R2 #3)', async () => {
    const runHarvestSpy = vi.fn().mockResolvedValue({ runSlug: 'run_test1' })
    const ds = {
      getRepository: () => ({
        findOne: vi.fn().mockResolvedValue({
          status: 'succeeded',
          recordsSeen: 0,
          recordsWritten: 0,
          errorsSummary: null,
        }),
        insert: vi.fn().mockResolvedValue(undefined),
      }),
    } as unknown as DataSource

    await runVisitWindowPullForOrg(
      {
        dataSource: ds,
        harvestService: { runHarvest: runHarvestSpy } as never,
      },
      {
        org: { id: 10, slug: 'org_test' } as never,
        connection: { id: 5 } as never,
        sourceRef: 'suno-visit-window-tier2',
        trigger: 'tier2',
        heldLease: { holder: 'h1', onHeartbeat: async () => {} },
        nowFn: () => new Date('2026-11-10T14:00:00.000Z'),
        signal: new AbortController().signal,
      },
    )

    expect(runHarvestSpy).toHaveBeenCalledWith(
      10,
      null,
      expect.objectContaining({
        excludeKinds: ['intake_submission'],
      }),
    )
  })

  it('computes 30-day retry lookback cutoff accurately (Bob L2)', () => {
    const now = new Date('2026-11-30T12:00:00.000Z')
    const cutoff = retryUnlinkedCutoff(now)
    expect(now.getTime() - cutoff.getTime()).toBe(
      RETRY_UNLINKED_LOOKBACK_DAYS * 24 * 60 * 60 * 1000,
    )
  })
})
