import { DEFINITION_VERSION } from '@quiver/definitions'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { Org } from '../../../entities/Org'
import { ScheduledWorkItem } from '../../../entities/ScheduledWorkItem'
import type * as CohortRecomputeLockModule from '../../rpt/cohortRecomputeLock'
import { writeCohortCompletionIfAbsent } from '../../rpt/cohortRecomputeAudit'
import {
  listDuePendingWork,
  listOperatorBackgroundWork,
  listScheduledWorkForOrg,
  reclaimStaleRunningWork,
} from '../scheduledWorkQueue'

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn(),
}))

vi.mock('../../config/env', () => ({
  getAuthSystemAuditOrgId: () => 1,
}))

vi.mock('../../rpt/cohortRecomputeLock', async () => {
  const actual = await vi.importActual<typeof CohortRecomputeLockModule>(
    '../../rpt/cohortRecomputeLock',
  )
  return {
    ...actual,
    releaseCohortRecomputeLock: vi.fn(),
  }
})

vi.mock('../../rpt/cohortRecomputeAudit', () => ({
  writeCohortCompletionIfAbsent: vi.fn().mockResolvedValue(true),
}))

const payload = {
  lockHolder: 'holder-1',
  from: '2026-01',
  to: '2026-01',
  actorUserId: 1,
  actorOrgId: 1,
  effectiveOrgId: 4,
  actingAsUserId: null,
  oldVersion: DEFINITION_VERSION,
  newVersion: DEFINITION_VERSION,
  environment: 'test',
  commitSha: null,
  runSlug: 'runslugrunslugrunslug1',
}

function row(overrides: Record<string, unknown>) {
  return {
    id: 1,
    slug: 'workslugworkslugworksl',
    orgId: 4,
    kind: 'vcp.precompute',
    payloadJson: {},
    status: 'pending',
    attempt: 0,
    outcome: null,
    availableAt: new Date('2026-06-01T12:00:00.000Z'),
    claimedAt: null,
    finishedAt: null,
    requestedByUserId: null,
    holder: null,
    lastError: null,
    resultCounts: null,
    ...overrides,
  }
}

describe('scheduled work queue coverage', () => {
  const workFind = vi.fn()
  const workFindOne = vi.fn()
  const orgFind = vi.fn()
  const query = vi.fn()

  const dataSource = {
    query,
    getRepository: (entity: unknown) =>
      entity === Org ? { find: orgFind } : { find: workFind, findOne: workFindOne },
  } as unknown as DataSource

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(writeCohortCompletionIfAbsent).mockResolvedValue(true)
  })

  it('claims nothing when the org list is empty', async () => {
    const rows = await listDuePendingWork(dataSource, new Date('2026-06-01T12:00:00.000Z'), 8, {
      orgIds: [],
    })
    expect(rows).toEqual([])
    expect(query).not.toHaveBeenCalled()
  })

  it('prefers a running row and fills a missing kind from the latest terminal row', async () => {
    workFind.mockResolvedValue([
      row({ id: 1, status: 'pending', kind: 'vcp.precompute' }),
      row({ id: 2, status: 'running', kind: 'vcp.precompute', holder: 'worker' }),
    ])
    workFindOne.mockImplementation(async (opts: { where: { kind: string } }) =>
      opts.where.kind === 'noah_es.drain_events'
        ? row({ id: 3, status: 'failed', kind: 'noah_es.drain_events', outcome: 'failed' })
        : null,
    )
    const listed = await listScheduledWorkForOrg(dataSource, 4)
    expect(listed.find((item) => item.kind === 'vcp.precompute')?.status).toBe('running')
    expect(listed.find((item) => item.kind === 'noah_es.drain_events')?.status).toBe('failed')
    expect(entityUnused()).toBe(ScheduledWorkItem.name)
  })

  it('renders operator rows with string dates, bad counts, and no orgs', async () => {
    workFind.mockResolvedValueOnce([]).mockResolvedValueOnce([])
    const empty = await listOperatorBackgroundWork(dataSource)
    expect(empty).toEqual([])
    expect(orgFind).not.toHaveBeenCalled()

    workFind
      .mockResolvedValueOnce([
        row({ id: 2, status: 'running', availableAt: '2026-06-01T12:00:00.000Z' }),
      ])
      .mockResolvedValueOnce([
        row({
          id: 1,
          status: 'succeeded',
          claimedAt: 'not-a-date',
          finishedAt: '2026-06-01T13:00:00.000Z',
          resultCounts: '{"hoursCells":1,"note":"x"}',
          lastError: 'handler_failed',
        }),
        row({ id: 3, status: 'failed', resultCounts: '{', claimedAt: null, finishedAt: null }),
        row({ id: 4, status: 'interrupted', resultCounts: ['nope'], orgId: 99 }),
      ])
    orgFind.mockResolvedValue([{ id: 4, slug: 'practice', name: 'Practice' }])
    const items = await listOperatorBackgroundWork(dataSource)
    expect(items.map((item) => item.slug).length).toBe(4)
    expect(items.find((item) => item.orgSlug === '')?.orgName).toBe('')
    expect(items.find((item) => item.status === 'succeeded')?.claimedAt).toBeNull()
    expect(items.find((item) => item.status === 'failed')?.resultCounts).toBeNull()
  })

  it('interrupts a cohort run with a bad payload and skips an update that lost the race', async () => {
    query.mockImplementation(async (sql: string, params: unknown[] = []) => {
      const compact = sql.replace(/\s+/g, ' ')
      if (compact.includes('heartbeat_at <')) return []
      if (compact.includes('kind = ?') && compact.includes('running')) {
        return [
          row({
            id: 8,
            kind: 'rpt.patient_cohorts_recompute',
            status: 'running',
            payloadJson: '{',
            holder: 'worker',
          }),
          row({
            id: 9,
            kind: 'rpt.patient_cohorts_recompute',
            status: 'running',
            payloadJson: JSON.stringify(payload),
            holder: 'worker',
          }),
          row({
            id: 10,
            kind: 'vcp.precompute',
            status: 'running',
            holder: 'worker',
          }),
        ]
      }
      if (compact.includes("outcome = 'interrupted'")) {
        return { affectedRows: Number(params[3]) === 10 ? 0 : 1 }
      }
      if (compact.includes('NOW(3)')) return [{ now: new Date('2026-06-01T12:00:00.000Z') }]
      return { affectedRows: 0 }
    })
    await reclaimStaleRunningWork(dataSource, new Date('2026-06-01T12:00:00.000Z'))
    expect(writeCohortCompletionIfAbsent).toHaveBeenCalledOnce()
  })
})

function entityUnused(): string {
  return ScheduledWorkItem.name
}
