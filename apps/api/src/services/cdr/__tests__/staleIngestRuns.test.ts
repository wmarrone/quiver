import { describe, expect, it, vi } from 'vitest'
import { In, type DataSource } from 'typeorm'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { LessThan } from 'typeorm'
import {
  interruptRunningScheduledIncrementalIngests,
  interruptStaleRunningIngests,
  isRunningIngestHeartbeatStale,
  SCHEDULED_HARVEST_SOURCE_REFS,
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

  it('lock-takeover interrupt targets both scheduled incremental and full source_ref', async () => {
    const now = new Date('2026-08-23T18:00:00.000Z')
    const update = vi.fn().mockResolvedValue({ affected: 2 })
    const ds = {
      getRepository: () => ({ update }),
    } as unknown as DataSource

    const n = await interruptRunningScheduledIncrementalIngests(ds, { now })
    expect(n).toBe(2)
    expect(update).toHaveBeenCalledWith(
      {
        status: 'running',
        sourceRef: In([...SCHEDULED_HARVEST_SOURCE_REFS]),
      },
      expect.objectContaining({
        status: 'interrupted',
        errorsSummary: expect.objectContaining({
          interrupted_reason: 'stale_scheduled_lock_takeover',
        }),
      }),
    )
  })
})
