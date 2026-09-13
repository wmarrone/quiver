import { describe, expect, it, vi } from 'vitest'
import { type DataSource } from 'typeorm'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { LessThan } from 'typeorm'
import {
  interruptRunningIngestsForOrg,
  interruptStaleRunningIngests,
  isRunningIngestHeartbeatStale,
  STALE_RUNNING_INGEST_MAX_AGE_MS,
  staleRunningUpdatedAtCutoff,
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

  it('marks a 6h+ running row interrupted and leaves a fresh one alone (via cutoff)', async () => {
    const now = new Date('2026-08-23T18:00:00.000Z')
    const update = vi.fn().mockResolvedValue({ affected: 1 })
    const ds = {
      getRepository: (entity: unknown) => {
        expect(entity).toBe(CdrIngestionRun)
        return { update }
      },
    } as unknown as DataSource

    const n = await interruptStaleRunningIngests(ds, { now })
    expect(n).toBe(1)
    const [where, set] = update.mock.calls[0] as [
      { status: string; updatedAt: unknown },
      { status: string },
    ]
    expect(where.status).toBe('running')
    expect(where.updatedAt).toEqual(LessThan(staleRunningUpdatedAtCutoff(now)))
    expect(where).not.toHaveProperty('startedAt')
    expect(set.status).toBe('interrupted')
    expect(STALE_RUNNING_INGEST_MAX_AGE_MS).toBe(6 * 60 * 60 * 1000)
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
      { orgId: 11, status: 'running' },
      expect.objectContaining({
        status: 'interrupted',
        errorsSummary: expect.objectContaining({
          interrupted_reason: 'stale_org_lease_takeover',
        }),
      }),
    )
  })
})
