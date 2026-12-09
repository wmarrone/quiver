import { describe, expect, it, vi } from 'vitest'
import { type DataSource, In, LessThan, Not } from 'typeorm'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import {
  interruptRunningIngestsForOrg,
  interruptStaleRunningIngests,
  isRunningIngestHeartbeatStale,
  SCHEDULED_HARVEST_SOURCE_REFS,
  STALE_RUNNING_INGEST_MAX_AGE_MS,
  staleRunningUpdatedAtCutoff,
  VISIT_DAY_INTAKE_SOURCE_REF,
  VISIT_WINDOW_CATCH_UP_SOURCE_REF,
  VISIT_WINDOW_HEARTBEAT_STALE_MS,
  VISIT_WINDOW_SOURCE_REFS,
  VISIT_WINDOW_TIER2_SOURCE_REF,
} from '../staleIngestRuns'

describe('staleIngestRuns', () => {
  it('keys off heartbeat, not started_at: a 12h run that ticked recently is live', () => {
    const now = new Date('2026-08-23T18:00:00.000Z')
    const startedAt = new Date('2026-08-23T06:00:00.000Z')
    const liveUpdatedAt = new Date('2026-08-23T17:59:00.000Z')
    const deadUpdatedAt = new Date('2026-08-23T11:00:00.000Z')
    expect(isRunningIngestHeartbeatStale(liveUpdatedAt, now)).toBe(false)
    expect(isRunningIngestHeartbeatStale(deadUpdatedAt, now)).toBe(true)
    expect(startedAt.getTime()).toBeLessThan(staleRunningUpdatedAtCutoff(now).getTime())
  })

  it('sweeps stale visit-window running rows past 90s and other running rows past 6h (via bound cutoff)', async () => {
    const now = new Date('2026-08-23T18:00:00.000Z')
    const update = vi
      .fn()
      .mockResolvedValueOnce({ affected: 1 })
      .mockResolvedValueOnce({ affected: 2 })
    const ds = {
      getRepository: (entity: unknown) => {
        expect(entity).toBe(CdrIngestionRun)
        return { update }
      },
    } as unknown as DataSource

    const n = await interruptStaleRunningIngests(ds, { now })
    expect(n).toBe(3)
    expect(update).toHaveBeenCalledTimes(2)

    const [vwWhere, vwSet] = update.mock.calls[0] as [
      { status: string; sourceRef: unknown; updatedAt: unknown },
      { status: string; errorsSummary: { stale_after_ms: number } },
    ]
    expect(vwWhere.status).toBe('running')
    expect(vwWhere.sourceRef).toEqual(
      In([...VISIT_WINDOW_SOURCE_REFS, VISIT_DAY_INTAKE_SOURCE_REF]),
    )
    expect(vwWhere.updatedAt).toEqual(LessThan(staleRunningUpdatedAtCutoff(now, 90_000)))
    expect(vwSet.status).toBe('interrupted')
    expect(vwSet.errorsSummary.stale_after_ms).toBe(90_000)

    const [where, set] = update.mock.calls[1] as [
      { status: string; updatedAt: unknown },
      { status: string },
    ]
    expect(where.status).toBe('running')
    expect(where.updatedAt).toEqual(LessThan(staleRunningUpdatedAtCutoff(now)))
    expect(where).not.toHaveProperty('startedAt')
    expect(set.status).toBe('interrupted')
    expect(STALE_RUNNING_INGEST_MAX_AGE_MS).toBe(6 * 60 * 60 * 1000)
    expect(VISIT_WINDOW_HEARTBEAT_STALE_MS).toBe(90_000)
    expect(SCHEDULED_HARVEST_SOURCE_REFS).toContain(VISIT_WINDOW_TIER2_SOURCE_REF)
    expect(SCHEDULED_HARVEST_SOURCE_REFS).toContain(VISIT_WINDOW_CATCH_UP_SOURCE_REF)
  })

  it('stale lease takeover interrupts only that org', async () => {
    const now = new Date('2026-08-23T18:00:00.000Z')
    const update = vi.fn().mockResolvedValue({ affected: 1 })
    const ds = {
      getRepository: () => ({ update }),
    } as unknown as DataSource

    const n = await interruptRunningIngestsForOrg(ds, 11, { now })
    expect(n).toBe(1)
    expect(update).toHaveBeenCalledWith(
      { orgId: 11, status: 'running', sourceRef: Not(VISIT_DAY_INTAKE_SOURCE_REF) },
      expect.objectContaining({
        status: 'interrupted',
        errorsSummary: expect.objectContaining({
          interrupted_reason: 'stale_org_lease_takeover',
        }),
      }),
    )
  })
})
