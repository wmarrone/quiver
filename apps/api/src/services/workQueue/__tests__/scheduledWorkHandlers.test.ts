import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { appendAuditEvent } from '../../audit/AuditLogWriter'
import { backfillVisitAnchorDates } from '../../vcp/backfillVisitAnchorDates'
import { runNoahEsCatchUpForOrg } from '../../noahEs/noahEsEventCatchUp'
import { precomputeAllOrgs, type PrecomputeVcpPlannerResult } from '../../vcp/precomputeVcpPlanner'
import { rebuildConcessionHistory } from '../../vcp/concessionMappingRebuild'
import { enqueueVcpPrecompute } from '../scheduledWorkQueue'
import { recheckVcpPrecomputeRequester } from '../vcpPrecomputeAccess'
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
  enqueueVcpPrecompute: vi.fn().mockResolvedValue({ slug: 'follow', status: 'pending' }),
  isVcpPrecomputeOrigin: (value: unknown) =>
    value === 'timezone-save' ||
    value === 'operator' ||
    value === 'operator-follow-on' ||
    value === 'concession-mapping' ||
    value === 'concession-mapping-reconcile',
}))

vi.mock('../../vcp/concessionMappingRebuild', () => ({
  rebuildConcessionHistory: vi.fn().mockResolvedValue({ rewrote: true }),
}))

vi.mock('../vcpPrecomputeAccess', () => ({
  recheckVcpPrecomputeRequester: vi.fn().mockResolvedValue({ ok: true, actingAsUserId: null }),
}))

vi.mock('../../noahEs/noahEsEventCatchUp', () => ({
  runNoahEsCatchUpForOrg: vi
    .fn()
    .mockResolvedValue({ outcome: 'completed', counts: { events: 2 } }),
}))

const backfill = vi.mocked(backfillVisitAnchorDates)
const precompute = vi.mocked(precomputeAllOrgs)
const enqueue = vi.mocked(enqueueVcpPrecompute)
const recheck = vi.mocked(recheckVcpPrecomputeRequester)
const rebuild = vi.mocked(rebuildConcessionHistory)

function item(overrides: Partial<ClaimedWorkItem> = {}): ClaimedWorkItem {
  return {
    id: 1,
    slug: 'work',
    orgId: 4,
    kind: 'vcp.recompute_visit_dates',
    payload: { scope: 'org' },
    attempt: 0,
    requestedByUserId: 8,
    origin: 'operator-follow-on',
    actingAsUserId: null,
    ...overrides,
  }
}

describe('runScheduledWorkHandler', () => {
  beforeEach(() => {
    backfill.mockClear()
    precompute.mockReset()
    enqueue.mockClear()
    recheck.mockReset()
    recheck.mockResolvedValue({ ok: true, actingAsUserId: null })
    rebuild.mockReset()
    rebuild.mockResolvedValue({ rewrote: true })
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
      expect.objectContaining({ origin: 'operator-follow-on', orgId: 4 }),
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
      item({ kind: 'vcp.precompute', payload: {}, origin: 'operator' }),
    )
    expect(result.outcome).toBe('skipped_ineligible')
    expect(precompute).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        orgIds: [4],
        recomputeVisitDates: false,
        cohortRequest: { actorUserId: 8, actingAsUserId: null, runSlug: 'work' },
      }),
    )
  })

  it('writes a failed completion and no rows when the requester fails the re-check', async () => {
    recheck.mockResolvedValue({ ok: false, reason: 'not_operator' })
    const query = vi.fn().mockResolvedValue([])
    const result = await runScheduledWorkHandler(
      { query } as unknown as DataSource,
      item({ kind: 'vcp.precompute', payload: {}, origin: 'operator' }),
    )
    expect(precompute).not.toHaveBeenCalled()
    expect(result.outcome).toBe('handler_failed')
    expect(appendAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        details: expect.objectContaining({ outcome: 'failed', reason: 'not_operator' }),
      }),
    )
  })

  it('writes no rows when a vcp.precompute row has no requesting user', async () => {
    const query = vi.fn().mockResolvedValue([])
    const result = await runScheduledWorkHandler(
      { query } as unknown as DataSource,
      item({ kind: 'vcp.precompute', payload: {}, origin: 'operator', requestedByUserId: null }),
    )
    expect(precompute).not.toHaveBeenCalled()
    expect(result.outcome).toBe('handler_failed')
    expect(appendAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actorUserId: null,
        details: expect.objectContaining({ outcome: 'failed', reason: 'no_requester' }),
      }),
    )
  })

  it('refuses a planner rebuild whose column origin is not on the allow-list', async () => {
    const query = vi.fn().mockResolvedValue([])
    const result = await runScheduledWorkHandler(
      { query } as unknown as DataSource,
      item({ kind: 'vcp.precompute', payload: {}, origin: 'nightly', requestedByUserId: 8 }),
    )
    expect(precompute).not.toHaveBeenCalled()
    expect(result.outcome).toBe('handler_failed')
    expect(appendAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        details: expect.objectContaining({ outcome: 'failed', reason: 'origin_refused' }),
      }),
    )
  })

  it('rejects a vcp.precompute payload that carries an origin', async () => {
    const query = vi.fn().mockResolvedValue([])
    const result = await runScheduledWorkHandler(
      { query } as unknown as DataSource,
      item({
        kind: 'vcp.precompute',
        payload: { origin: 'operator' },
        origin: 'operator',
        requestedByUserId: 8,
      }),
    )
    expect(precompute).not.toHaveBeenCalled()
    expect(result.outcome).toBe('handler_failed')
    expect(appendAuditEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        details: expect.objectContaining({ outcome: 'failed', reason: 'payload_origin' }),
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
      item({ kind: 'vcp.precompute', payload: {}, origin: 'operator' }),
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
      item({ kind: 'vcp.precompute', payload: {}, origin: 'operator' }),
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

  it('keeps a successful precompute when the follow-on mapping rebuild misses', async () => {
    precompute.mockResolvedValue({
      from: { year: 2026, month: 1 },
      to: { year: 2026, month: 9 },
      orgIds: [4],
      dryRun: false,
      visitAnchorDatesUpdated: 0,
      results: [
        {
          orgId: 4,
          slug: 'org',
          hoursCells: 3,
          cohortMonths: 2,
          snapshotCells: 1,
          completed: true,
        },
      ],
    } satisfies PrecomputeVcpPlannerResult)
    rebuild.mockResolvedValue({ rewrote: false, reason: 'incomplete' })
    const ds = {
      query: vi.fn().mockResolvedValue([
        {
          currentRevision: 4,
          recomputedRevision: 1,
          updatedAt: new Date(),
        },
      ]),
    } as unknown as DataSource
    const result = await runScheduledWorkHandler(
      ds,
      item({ kind: 'vcp.precompute', payload: {}, origin: 'timezone-save' }),
    )
    expect(result).toEqual({
      outcome: 'completed',
      counts: {
        hoursCells: 3,
        cohortMonths: 2,
        snapshotCells: 1,
        visitAnchorDatesUpdated: 0,
      },
    })
    expect(rebuild).toHaveBeenCalledWith(
      expect.objectContaining({
        identity: expect.objectContaining({
          actorUserId: 8,
          actorOrgId: 1,
          effectiveOrgId: 4,
          actingAsUserId: null,
        }),
      }),
    )
  })

  it('logs an incomplete mapping rebuild as failed and leaves the queue to retry', async () => {
    rebuild.mockResolvedValue({ rewrote: false, reason: 'incomplete' })
    const ds = {
      query: vi.fn().mockResolvedValue([
        {
          currentRevision: 3,
          recomputedRevision: 1,
          recomputingRevision: null,
          updatedAt: new Date(),
        },
      ]),
      getRepository: () => ({
        findOne: vi.fn().mockResolvedValue({ id: 4, deactivatedAt: null }),
      }),
    } as unknown as DataSource
    const result = await runScheduledWorkHandler(
      ds,
      item({
        kind: 'vcp.precompute',
        payload: {},
        origin: 'concession-mapping-reconcile',
        requestedByUserId: null,
      }),
    )
    expect(result.outcome).toBe('handler_failed')
    expect(workOutcomeFailed(result.outcome)).toBe(true)
    expect(rebuild).toHaveBeenCalledOnce()
  })

  it('refuses a reconcile with a requester, a payload, or a missing org, and skips a clean marker', async () => {
    const dirty = {
      query: vi.fn().mockResolvedValue([
        {
          currentRevision: 2,
          recomputedRevision: 2,
          recomputingRevision: null,
          updatedAt: new Date(),
        },
      ]),
      getRepository: () => ({
        findOne: vi.fn().mockResolvedValue(null),
      }),
    } as unknown as DataSource
    const inactive = await runScheduledWorkHandler(
      dirty,
      item({
        kind: 'vcp.precompute',
        payload: {},
        origin: 'concession-mapping-reconcile',
        requestedByUserId: null,
      }),
    )
    expect(inactive.outcome).toBe('skipped_ineligible')
    expect(rebuild).not.toHaveBeenCalled()

    const refused = await runScheduledWorkHandler(
      dirty,
      item({
        kind: 'vcp.precompute',
        payload: { extra: true },
        origin: 'concession-mapping-reconcile',
        requestedByUserId: null,
      }),
    )
    expect(refused.outcome).toBe('handler_failed')

    const withRequester = await runScheduledWorkHandler(
      dirty,
      item({
        kind: 'vcp.precompute',
        payload: {},
        origin: 'concession-mapping-reconcile',
        requestedByUserId: 9,
      }),
    )
    expect(withRequester.outcome).toBe('handler_failed')

    const noRequester = await runScheduledWorkHandler(
      dirty,
      item({
        kind: 'vcp.precompute',
        payload: {},
        origin: 'concession-mapping',
        requestedByUserId: null,
      }),
    )
    expect(noRequester.outcome).toBe('handler_failed')
    expect(precompute).not.toHaveBeenCalled()

    const clean = {
      query: dirty.query,
      getRepository: () => ({
        findOne: vi.fn().mockResolvedValue({ id: 4, deactivatedAt: null }),
      }),
    } as unknown as DataSource
    const done = await runScheduledWorkHandler(
      clean,
      item({
        kind: 'vcp.precompute',
        payload: {},
        origin: 'concession-mapping-reconcile',
        requestedByUserId: null,
      }),
    )
    expect(done.outcome).toBe('completed')
    expect(rebuild).not.toHaveBeenCalled()
    expect(precompute).not.toHaveBeenCalled()
  })

  it('does not treat a lock held by another runner as a failed rebuild', async () => {
    rebuild.mockResolvedValue({ rewrote: false, reason: 'lock_held' })
    const ds = {
      query: vi.fn().mockResolvedValue([
        {
          currentRevision: 2,
          recomputedRevision: 1,
          recomputingRevision: null,
          updatedAt: new Date(),
        },
      ]),
      getRepository: () => ({
        findOne: vi.fn().mockResolvedValue({ id: 4, deactivatedAt: null }),
      }),
    } as unknown as DataSource
    const result = await runScheduledWorkHandler(
      ds,
      item({
        kind: 'vcp.precompute',
        payload: {},
        origin: 'concession-mapping-reconcile',
        requestedByUserId: null,
      }),
    )
    expect(result.outcome).toBe('completed')
    expect(workOutcomeFailed(result.outcome)).toBe(false)
  })
})
