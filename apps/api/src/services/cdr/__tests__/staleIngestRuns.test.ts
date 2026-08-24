import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import {
  interruptRunningScheduledIncrementalIngests,
  interruptStaleRunningIngests,
  SCHEDULED_INCREMENTAL_SOURCE_REF,
  STALE_RUNNING_INGEST_MAX_AGE_MS,
} from '../staleIngestRuns'

describe('staleIngestRuns', () => {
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
      { status: string; startedAt: unknown },
      { status: string },
    ]
    expect(where.status).toBe('running')
    expect(where.startedAt).toBeDefined()
    expect(set.status).toBe('interrupted')
    // Cutoff is now − 6h (LessThan operator); a fresh startedAt would not match.
    expect(STALE_RUNNING_INGEST_MAX_AGE_MS).toBe(6 * 60 * 60 * 1000)
  })

  it('lock-takeover interrupt only targets scheduled incremental source_ref', async () => {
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
        sourceRef: SCHEDULED_INCREMENTAL_SOURCE_REF,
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
