import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { backfillVisitAnchorDates } from '../../vcp/backfillVisitAnchorDates'
import { precomputeAllOrgs } from '../../vcp/precomputeVcpPlanner'
import { enqueueScheduledWork } from '../scheduledWorkQueue'
import { runScheduledWorkHandler } from '../scheduledWorkHandlers'
import { parseVisitDatePayload } from '../scheduledWorkPayload'
import type { ClaimedWorkItem } from '../scheduledWorkQueue'

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../config/env', () => ({
  getAuthSystemAuditOrgId: () => 1,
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
      expect.objectContaining({ orgIds: [4], recomputeVisitDates: false }),
    )
  })
})
