import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { appendAuditEvent } from '../../audit/AuditLogWriter'
import { backfillVisitAnchorDates } from '../../vcp/backfillVisitAnchorDates'
import { runNoahEsCatchUpForOrg } from '../../noahEs/noahEsEventCatchUp'
import { precomputeAllOrgs, type PrecomputeVcpPlannerResult } from '../../vcp/precomputeVcpPlanner'
import { enqueueScheduledWork } from '../scheduledWorkQueue'
import { runScheduledWorkHandler, workOutcomeFailed } from '../scheduledWorkHandlers'
import { parseVisitDatePayload } from '../scheduledWorkPayload'
import type { ClaimedWorkItem } from '../scheduledWorkQueue'

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../config/env', () => ({
  getAuthSystemAuditOrgId: () => 1,
  getEnvName: () => 'test',
  getCommitSha: () => null,
}))

vi.mock('../../vcp/backfillVisitAnchorDates', () => ({
  backfillVisitAnchorDates: vi.fn().mockResolvedValue(2),
}))

vi.mock('../../vcp/precomputeVcpPlanner', () => ({
  precomputeAllOrgs: vi.fn(),
}))

vi.mock('../scheduledWorkQueue', () => ({
  enqueueScheduledWork: vi.fn().mockResolvedValue({ slug: 'follow', status: 'pending' }),
}))

vi.mock('../../noahEs/noahEsEventCatchUp', () => ({
  runNoahEsCatchUpForOrg: vi
    .fn()
    .mockResolvedValue({ outcome: 'completed', counts: { events: 2 } }),
}))

const backfill = vi.mocked(backfillVisitAnchorDates)
const precompute = vi.mocked(precomputeAllOrgs)
const enqueue = vi.mocked(enqueueScheduledWork)

function item(overrides: Partial<ClaimedWorkItem> = {}): ClaimedWorkItem {
  return {
    id: 1,
    slug: 'work',
    orgId: 4,
    kind: 'vcp.recompute_visit_dates',
    payload: { scope: 'org' },
    attempt: 0,
    requestedByUserId: 8,
    ...overrides,
  }
}

describe('runScheduledWorkHandler', () => {
  beforeEach(() => {
    backfill.mockClear()
    precompute.mockReset()
    enqueue.mockClear()
  })

  it('enqueues planner precompute after a visit-date run', async () => {
    const result = await runScheduledWorkHandler({} as DataSource, item())
    expect(result.outcome).toBe('completed')
    expect(backfill).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ orgIds: [4], force: true, locationIds: undefined }),
    )
    expect(enqueue).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: 'vcp.precompute', orgId: 4, payload: {} }),
    )
  })

  it('does not rewrite the practice when no location slug resolves', async () => {
    const ds = {
      getRepository: () => ({
        find: vi.fn().mockResolvedValue([]),
      }),
    } as unknown as DataSource
    const result = await runScheduledWorkHandler(
      ds,
      item({ payload: { scope: 'locations', locationSlugs: ['missing'] } }),
    )
    expect(result.outcome).toBe('skipped_no_locations')
    expect(backfill).not.toHaveBeenCalled()
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('passes resolved location ids and ignores slugs outside the org', async () => {
    const ds = {
      getRepository: () => ({
        find: vi.fn().mockResolvedValue([{ id: 9, slug: 'north' }]),
      }),
    } as unknown as DataSource
    await runScheduledWorkHandler(
      ds,
      item({ payload: { scope: 'locations', locationSlugs: ['north', 'north', 'other-org'] } }),
    )
    expect(backfill).toHaveBeenCalledWith(
      ds,
      expect.objectContaining({ locationIds: [9], force: true }),
    )
  })

  it('does not widen a malformed visit-date payload to the practice', async () => {
    expect(parseVisitDatePayload(null)).toEqual({ scope: 'locations', locationSlugs: [] })
    expect(parseVisitDatePayload({ scope: 'practice' })).toEqual({
      scope: 'locations',
      locationSlugs: [],
    })
    const result = await runScheduledWorkHandler({} as DataSource, item({ payload: {} }))
    expect(result.outcome).toBe('skipped_no_locations')
    expect(backfill).not.toHaveBeenCalled()
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('fails closed on an unknown kind', async () => {
    const result = await runScheduledWorkHandler(
      {} as DataSource,
      item({ kind: 'vcp.other' as ClaimedWorkItem['kind'], payload: {} }),
    )
    expect(result.outcome).toBe('unknown_kind')
    expect(precompute).not.toHaveBeenCalled()
    expect(backfill).not.toHaveBeenCalled()
  })

  it('finishes ineligible practices without a bare success', async () => {
    precompute.mockResolvedValue({
      from: { year: 2026, month: 1 },
      to: { year: 2026, month: 1 },
      orgIds: [],
      dryRun: false,
      visitAnchorDatesUpdated: 0,
      results: [],
    })
    const result = await runScheduledWorkHandler(
      {} as DataSource,
      item({ kind: 'vcp.precompute', payload: {} }),
    )
    expect(result.outcome).toBe('skipped_ineligible')
    expect(precompute).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        orgIds: [4],
        recomputeVisitDates: false,
        cohortRequest: { actorUserId: 8, actingAsUserId: null },
      }),
    )
  })

  it('uses the work-queue actor when the precompute row has no requester', async () => {
    precompute.mockResolvedValue({
      from: { year: 2026, month: 1 },
      to: { year: 2026, month: 1 },
      orgIds: [4],
      dryRun: false,
      visitAnchorDatesUpdated: 0,
      results: [{ orgId: 4, slug: 'practice', hoursCells: 0, cohortMonths: 0, snapshotCells: 0 }],
    })
    await runScheduledWorkHandler(
      {} as DataSource,
      item({ kind: 'vcp.precompute', payload: {}, requestedByUserId: null }),
    )
    expect(precompute).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        cohortRequest: {
          actorUserId: null,
          actingAsUserId: null,
          systemActor: expect.stringMatching(/^work-queue:vcp\.precompute:\S+$/),
        },
      }),
    )
  })

  it('treats cohort failure outcomes as failed and refuses a malformed payload', async () => {
    expect(workOutcomeFailed('completed')).toBe(false)
    for (const outcome of [
      'handler_failed',
      'unknown_kind',
      'cohort_lock_lost',
      'lock_expired_before_start',
      'completion_audit_failed',
      'version_changed',
      'malformed_payload',
    ]) {
      expect(workOutcomeFailed(outcome)).toBe(true)
    }
    const result = await runScheduledWorkHandler(
      {} as DataSource,
      item({ kind: 'rpt.patient_cohorts_recompute', payload: { lockHolder: 'x' } }),
    )
    expect(result.outcome).toBe('malformed_payload')
    expect(result.counts).toEqual({})
  })

  it('still returns the handler result when the run audit insert throws', async () => {
    vi.mocked(appendAuditEvent).mockRejectedValueOnce(new Error('audit down'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    precompute.mockResolvedValue({
      from: { year: 2026, month: 1 },
      to: { year: 2026, month: 1 },
      orgIds: [4],
      dryRun: false,
      results: [{}],
      visitAnchorDatesUpdated: 0,
    } as PrecomputeVcpPlannerResult)
    const result = await runScheduledWorkHandler(
      {} as DataSource,
      item({ kind: 'vcp.precompute', payload: {} }),
    )
    expect(result.outcome).toBe('completed')
    expect(result.counts).toMatchObject({ hoursCells: 0, cohortMonths: 0, snapshotCells: 0 })
    expect(error).toHaveBeenCalledWith(expect.stringContaining('audit-failed'), expect.any(Error))
    error.mockRestore()
  })

  it('skips an ineligible org and runs a Noah catch-up only when the tick passed a context', async () => {
    precompute.mockResolvedValue({
      from: { year: 2026, month: 1 },
      to: { year: 2026, month: 1 },
      orgIds: [],
      dryRun: false,
      results: [],
      visitAnchorDatesUpdated: 0,
    })
    const skipped = await runScheduledWorkHandler(
      {} as DataSource,
      item({ kind: 'vcp.precompute', payload: {} }),
    )
    expect(skipped.outcome).toBe('skipped_ineligible')

    const missing = await runScheduledWorkHandler(
      {} as DataSource,
      item({ kind: 'noah_es.drain_events' }),
    )
    expect(missing.outcome).toBe('not_configured')

    const caught = await runScheduledWorkHandler(
      {} as DataSource,
      item({ kind: 'noah_es.drain_events' }),
      undefined,
      { holderId: 'worker', secrets: {} as never, encryptedFields: {} as never },
    )
    expect(caught).toEqual({ outcome: 'completed', counts: { events: 2 } })
    expect(runNoahEsCatchUpForOrg).toHaveBeenCalledOnce()
  })
})
