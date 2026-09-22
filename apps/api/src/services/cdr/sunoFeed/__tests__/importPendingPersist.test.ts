import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { CdrInboundFile } from '../../../../entities/CdrInboundFile'
import type { CdrIngestionRun } from '../../../../entities/CdrIngestionRun'
import type { Org } from '../../../../entities/Org'
import type { OrgEhrConnection } from '../../../../entities/OrgEhrConnection'
import type { FeedCandidate } from '../feedCandidates'
import type * as FeedCandidatesModule from '../feedCandidates'
import { importPendingFeedFiles } from '../importPendingFeedFiles'
import { importAppointmentFeedFile } from '../importAppointmentFile'
import { persistFileProgress } from '../persistFileProgress'
import { listFeedImportCandidates } from '../feedCandidates'
import { shouldSkipFeedDrainResidual } from '../feedImportConstants'
import { shouldClearPendingFileImport } from '../../scheduledHarvestJob'

vi.mock('../importAppointmentFile', () => ({
  importAppointmentFeedFile: vi.fn(),
}))

vi.mock('../importPatientFile', () => ({
  importPatientFeedFile: vi.fn(),
  setPatientCsvGateIfNeeded: vi.fn(),
}))

vi.mock('../persistFileProgress', () => ({
  persistFileProgress: vi.fn(),
}))

vi.mock('../feedCandidates', async (importOriginal) => {
  const actual = await importOriginal<typeof FeedCandidatesModule>()
  return {
    ...actual,
    listFeedImportCandidates: vi.fn(),
  }
})

const importAppt = vi.mocked(importAppointmentFeedFile)
const persist = vi.mocked(persistFileProgress)
const listCandidates = vi.mocked(listFeedImportCandidates)

function candidate(): FeedCandidate {
  return {
    kind: 'appointment',
    nightKey: '2026-09-08',
    windowFrom: new Date('2026-09-08T00:00:00.000Z'),
    drop: { deliveryId: '2026_09_08_04_01_56' } as FeedCandidate['drop'],
    file: {
      id: 7,
      slug: 'fileslug12345678901234567',
      sunoPracticeId: '1663',
      rowCount: 1,
      importCursorRow: 0,
      importedAt: null,
    } as CdrInboundFile,
  }
}

function ds(): DataSource {
  const qb = {
    innerJoinAndSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getMany: vi.fn().mockResolvedValue([]),
  }
  return {
    getRepository: () => ({
      createQueryBuilder: () => qb,
      count: async () => 0,
      update: async () => ({}),
    }),
    transaction: async (fn: (m: unknown) => Promise<unknown>) => fn({}),
  } as unknown as DataSource
}

async function runWalker(extra: { drainUntilEmpty?: boolean } = {}) {
  return importPendingFeedFiles({
    dataSource: ds(),
    org: { id: 1, ehrPracticeId: '1663', ehrSystem: 1 } as Org,
    connection: { id: 1, patientCsvImportedAt: null } as OrgEhrConnection,
    run: { id: '1' } as CdrIngestionRun,
    splitGet: { getObjectStreamByKey: async () => ({ body: null as never, contentLength: 0 }) },
    onHeartbeat: async () => {},
    now: () => new Date('2026-09-08T12:00:00.000Z'),
    budgetMs: 60_000,
    ...extra,
  })
}

describe('importPendingFeedFiles EOF persist', () => {
  it('nulls the cursor and stays importing when EOF has deferred rows', async () => {
    listCandidates.mockResolvedValue([candidate()])
    importAppt.mockResolvedValue({
      reachedEof: true,
      applied: 0,
      deferred: 1,
      rowErrors: 0,
      unattached: 0,
      skipped: 0,
      lastProcessedRow: 0,
      headerError: null,
    })
    persist.mockClear()

    await runWalker()
    expect(persist).toHaveBeenCalledWith(
      {},
      7,
      expect.objectContaining({
        importStatus: 'importing',
        importCursorRow: null,
        deferredRowCount: 1,
      }),
    )
  })

  it('resume-to-EOF with prefix deferred stays importing and nulls the cursor', async () => {
    listCandidates.mockResolvedValue([
      {
        ...candidate(),
        file: {
          ...candidate().file,
          rowCount: 600,
          importCursorRow: 499,
        } as CdrInboundFile,
      },
    ])
    importAppt.mockResolvedValue({
      reachedEof: true,
      applied: 597,
      deferred: 3,
      rowErrors: 0,
      unattached: 0,
      skipped: 0,
      lastProcessedRow: 599,
      headerError: null,
    })
    persist.mockClear()

    await runWalker()
    expect(persist).toHaveBeenCalledWith(
      {},
      7,
      expect.objectContaining({
        importStatus: 'importing',
        importCursorRow: null,
        deferredRowCount: 3,
        appliedRowCount: 597,
      }),
    )
  })

  it('persists gap when the header is unusable', async () => {
    listCandidates.mockResolvedValue([candidate()])
    importAppt.mockResolvedValue({
      reachedEof: false,
      applied: 0,
      deferred: 0,
      rowErrors: 0,
      unattached: 0,
      skipped: 0,
      lastProcessedRow: null,
      headerError: 'missing headers: appointment_id',
    })
    persist.mockClear()

    await runWalker()
    expect(persist).toHaveBeenCalledWith(
      {},
      7,
      expect.objectContaining({
        importStatus: 'gap',
        importCursorRow: null,
      }),
    )
  })

  it('consumes at EOF when leftovers are only unattached', async () => {
    listCandidates.mockResolvedValue([
      {
        ...candidate(),
        file: { ...candidate().file, rowCount: 17 } as CdrInboundFile,
      },
    ])
    importAppt.mockResolvedValue({
      reachedEof: true,
      applied: 0,
      deferred: 0,
      rowErrors: 0,
      unattached: 17,
      skipped: 0,
      lastProcessedRow: 16,
      headerError: null,
    })
    persist.mockClear()

    await runWalker()
    expect(persist).toHaveBeenCalledWith(
      {},
      7,
      expect.objectContaining({
        importStatus: 'consumed',
        unattachedRowCount: 17,
        deferredRowCount: 0,
      }),
    )
  })

  it('drain ticks skip held leftovers so skipResidual can stay false', async () => {
    listCandidates.mockResolvedValue([
      {
        ...candidate(),
        file: {
          ...candidate().file,
          importStatus: 'importing',
          importCursorRow: null,
        } as CdrInboundFile,
      },
    ])
    importAppt.mockClear()
    const pass = await runWalker({ drainUntilEmpty: true })
    expect(importAppt).not.toHaveBeenCalled()
    expect(pass.remainingCandidateCount).toBe(0)
    expect(pass.walkerElapsedMs).toBeLessThan(1_000)
    const skipResidual = shouldSkipFeedDrainResidual({
      drainUntilEmpty: true,
      budgetStopped: pass.budgetStopped,
      walkerElapsedMs: pass.walkerElapsedMs,
    })
    expect(skipResidual).toBe(false)
    expect(
      shouldClearPendingFileImport({
        remaining: pass.remainingCandidateCount,
        status: 'succeeded',
        errorsSummary: { feed_drain: { skipResidual } },
      }),
    ).toBe(true)
  })

  it('ordinary ticks still walk held leftovers', async () => {
    listCandidates.mockResolvedValue([
      {
        ...candidate(),
        file: {
          ...candidate().file,
          importStatus: 'importing',
          importCursorRow: null,
        } as CdrInboundFile,
      },
    ])
    importAppt.mockReset()
    importAppt.mockResolvedValue({
      reachedEof: true,
      applied: 0,
      deferred: 1,
      rowErrors: 0,
      unattached: 0,
      skipped: 0,
      lastProcessedRow: 0,
      headerError: null,
    })
    await runWalker()
    expect(importAppt).toHaveBeenCalled()
  })
})
