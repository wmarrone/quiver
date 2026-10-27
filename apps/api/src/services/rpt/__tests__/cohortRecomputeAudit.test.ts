import { DEFINITION_VERSION } from '@quiver/definitions'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { getEnvName } from '../../../config/env'
import { appendAuditEvent } from '../../audit/AuditLogWriter'
import {
  assertCohortAuditDetails,
  CohortAuditDetailsError,
  nightlyCohortSystemActor,
  systemAuditIdentity,
  workQueuePrecomputeSystemActor,
  writeCohortCompletionIfAbsent,
  writeCohortIntentJob,
  writeCohortSkip,
} from '../cohortRecomputeAudit'

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn().mockResolvedValue(undefined),
}))

describe('cohort recompute audit details', () => {
  it('rejects lockHolder and patient keys instead of stripping them', () => {
    expect(() => assertCohortAuditDetails({ runSlug: 'abc', lockHolder: 'h' }, 'paired')).toThrow(
      CohortAuditDetailsError,
    )
    expect(() => assertCohortAuditDetails({ runSlug: 'abc', patientId: 1 }, 'paired')).toThrow(
      CohortAuditDetailsError,
    )
    expect(() => assertCohortAuditDetails({ from: '2026-01', patientName: 'x' }, 'skip')).toThrow(
      CohortAuditDetailsError,
    )
  })

  it('requires runSlug on a paired row', () => {
    expect(() => assertCohortAuditDetails({ from: '2026-01', to: '2026-02' }, 'paired')).toThrow(
      /runSlug/,
    )
  })

  it('names unattended actors with the environment', () => {
    expect(nightlyCohortSystemActor()).toBe(`vcp-nightly:${getEnvName()}`)
    expect(workQueuePrecomputeSystemActor()).toBe(`work-queue:vcp.precompute:${getEnvName()}`)
  })

  it('refuses an unattended skip that has no system actor', async () => {
    const dataSource = { query: vi.fn() } as unknown as DataSource
    await expect(
      writeCohortSkip(
        dataSource,
        4,
        { actorUserId: null, actorOrgId: 1, effectiveOrgId: 4, actingAsUserId: null },
        { from: '2026-01', to: '2026-02', environment: 'test' },
      ),
    ).rejects.toThrow(/systemActor/)
    expect(appendAuditEvent).not.toHaveBeenCalled()
  })

  it('omits systemActor on an operator skip and writes a job intent', async () => {
    const dataSource = { query: vi.fn().mockResolvedValue([]) } as unknown as DataSource
    await writeCohortSkip(
      dataSource,
      4,
      { actorUserId: 8, actorOrgId: 1, effectiveOrgId: 4, actingAsUserId: null },
      { from: '2026-01', to: '2026-02', environment: 'test' },
    )
    await writeCohortIntentJob(
      dataSource,
      4,
      {
        actorUserId: null,
        actorOrgId: 1,
        effectiveOrgId: 4,
        actingAsUserId: null,
        systemActor: nightlyCohortSystemActor(),
      },
      {
        runSlug: 'runslugrunslugrunslug1',
        from: '2026-01',
        to: '2026-02',
        orgId: 4,
        oldVersion: DEFINITION_VERSION,
        newVersion: DEFINITION_VERSION,
        environment: 'test',
        commitSha: null,
      },
    )
    expect(appendAuditEvent).toHaveBeenCalledTimes(2)
    expect(systemAuditIdentity(4, '', null, null).systemActor).toBeUndefined()
    expect(systemAuditIdentity(4, 'vcp-nightly:test', 8, 3).systemActor).toBe('vcp-nightly:test')
  })

  it('does not write a second completion for the same run', async () => {
    const dataSource = {
      query: vi
        .fn()
        .mockResolvedValue([
          { details: { outcome: 'succeeded', monthsVisited: 1, rowsDeleted: 0, rowsInserted: 0 } },
        ]),
    } as unknown as DataSource
    const wrote = await writeCohortCompletionIfAbsent(
      dataSource,
      4,
      {
        actorUserId: null,
        actorOrgId: 1,
        effectiveOrgId: 4,
        actingAsUserId: null,
        systemActor: 'vcp-nightly:test',
      },
      {
        runSlug: 'runslugrunslugrunslug1',
        from: '2026-01',
        to: '2026-01',
        orgId: 4,
        oldVersion: DEFINITION_VERSION,
        newVersion: DEFINITION_VERSION,
        environment: 'test',
        commitSha: null,
        outcome: 'succeeded',
        monthsVisited: 1,
        rowsDeleted: 0,
        rowsInserted: 0,
      },
    )
    expect(wrote).toBe(false)
  })
})
