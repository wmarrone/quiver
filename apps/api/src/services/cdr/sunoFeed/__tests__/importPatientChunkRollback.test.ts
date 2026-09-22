import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityManager } from 'typeorm'
import type { CdrInboundDrop } from '../../../../entities/CdrInboundDrop'
import type { CdrInboundFile } from '../../../../entities/CdrInboundFile'
import { applyFeedRow } from '../applyFeedRow'
import type { FeedCandidate } from '../feedCandidates'
import type * as FeedImportConstants from '../feedImportConstants'
import { importPatientFeedFile } from '../importPatientFile'
import { persistFileProgress } from '../persistFileProgress'

vi.mock('../applyFeedRow', () => ({
  applyFeedRow: vi.fn(),
}))

vi.mock('../persistFileProgress', () => ({
  persistFileProgress: vi.fn(),
}))

vi.mock('../feedImportConstants', async (importOriginal) => {
  const actual = await importOriginal<typeof FeedImportConstants>()
  return { ...actual, FEED_IMPORT_CHUNK_SIZE: 3 }
})

const applyMock = vi.mocked(applyFeedRow)
const persistMock = vi.mocked(persistFileProgress)

function csv(lines: string[]): Readable {
  return Readable.from([lines.join('\n') + '\n'])
}

const THREE_ROWS = ['practice_id,patient_id', '1663,1', '1663,2', '1663,3']
const SIX_ROWS = [...THREE_ROWS, '1663,4', '1663,5', '1663,6']

function candidate(cursor: number | null, applied = 0, rowCount = 3): FeedCandidate {
  return {
    kind: 'patient',
    nightKey: '2026-09-08',
    windowFrom: new Date('2026-09-08T00:00:00.000Z'),
    drop: { deliveryId: '2026_09_08_04_01_56' } as CdrInboundDrop,
    file: {
      id: 3,
      slug: 'fileslug12345678901234567',
      splitS3Key: 'cdr/suno/split/1663/patient/2026_09_08_v1.csv',
      sunoPracticeId: '1663',
      rowCount,
      importCursorRow: cursor,
      appliedRowCount: applied,
      deferredRowCount: 0,
      rowErrorCount: 0,
      importedAt: null,
    } as CdrInboundFile,
  }
}

function makeDs(): DataSource {
  const manager = {
    getRepository: () => ({ find: async () => [], findOne: async () => null, update: async () => ({}) }),
  } as unknown as EntityManager
  let active = false
  return {
    transaction: async (fn: (m: EntityManager) => Promise<unknown>) => fn(manager),
    createQueryRunner: () => ({
      connect: async () => {},
      startTransaction: async () => {
        active = true
      },
      commitTransaction: async () => {
        active = false
      },
      rollbackTransaction: async () => {
        active = false
      },
      release: async () => {},
      get isTransactionActive() {
        return active
      },
      manager,
    }),
  } as unknown as DataSource
}

async function runPass(opts: {
  body: string[]
  cursor: number | null
  applied?: number
  rowCount?: number
}) {
  return importPatientFeedFile({
    dataSource: makeDs(),
    orgId: 1,
    ehrSystem: 1,
    runId: '1',
    candidate: candidate(opts.cursor, opts.applied ?? 0, opts.rowCount ?? opts.body.length - 1),
    splitGet: {
      getObjectStreamByKey: async () => ({ body: csv(opts.body), contentLength: 10 }),
    },
    deadlineMs: Date.now() + 60_000,
    onHeartbeat: async () => {},
    onApplied: async () => {},
  })
}

describe('patient chunk rollback', () => {
  it('mid-chunk throw (apply, apply, throw before flush) keeps the previous committed cursor', async () => {
    applyMock.mockReset()
    persistMock.mockReset().mockResolvedValue(undefined)
    applyMock
      .mockResolvedValueOnce({ wasNewCapture: true, applied: true })
      .mockResolvedValueOnce({ wasNewCapture: true, applied: true })
      .mockRejectedValueOnce(new Error('missing T'))

    const first = await runPass({ body: THREE_ROWS, cursor: null })
    expect(first.reachedEof).toBe(false)
    expect(first.lastProcessedRow).toBeNull()
    expect(first.applied).toBe(0)
    expect(first.rowErrors).toBe(0)
    expect(persistMock).toHaveBeenCalledWith(
      expect.anything(),
      3,
      expect.objectContaining({
        importStatus: 'importing',
        importCursorRow: null,
        appliedRowCount: 0,
      }),
    )
    expect(persistMock.mock.calls.some((c) => c[2]?.importCursorRow === 0)).toBe(false)
    expect(persistMock.mock.calls.some((c) => c[2]?.importCursorRow === 1)).toBe(false)
    expect(persistMock.mock.calls.some((c) => c[2]?.importCursorRow === 2)).toBe(false)

    applyMock.mockReset()
    applyMock.mockResolvedValue({ wasNewCapture: true, applied: true })
    persistMock.mockClear()

    const second = await runPass({ body: THREE_ROWS, cursor: null })
    expect(second.reachedEof).toBe(true)
    expect(second.applied).toBe(3)
    expect(applyMock).toHaveBeenCalledTimes(3)
  })

  it('after a flush, mid-chunk throw keeps that flush cursor — not the failing row', async () => {
    applyMock.mockReset()
    persistMock.mockReset().mockResolvedValue(undefined)
    applyMock
      .mockResolvedValueOnce({ wasNewCapture: true, applied: true })
      .mockResolvedValueOnce({ wasNewCapture: true, applied: true })
      .mockResolvedValueOnce({ wasNewCapture: true, applied: true })
      .mockResolvedValueOnce({ wasNewCapture: true, applied: true })
      .mockResolvedValueOnce({ wasNewCapture: true, applied: true })
      .mockRejectedValueOnce(new Error('missing T'))

    const first = await runPass({ body: SIX_ROWS, cursor: null, rowCount: 6 })
    expect(first.reachedEof).toBe(false)
    expect(first.lastProcessedRow).toBe(2)
    expect(first.applied).toBe(3)
    expect(persistMock).toHaveBeenCalledWith(
      expect.anything(),
      3,
      expect.objectContaining({
        importCursorRow: 2,
        appliedRowCount: 3,
      }),
    )
    expect(persistMock.mock.calls.some((c) => c[2]?.importCursorRow === 4)).toBe(false)
    expect(persistMock.mock.calls.some((c) => c[2]?.importCursorRow === 5)).toBe(false)

    applyMock.mockReset()
    applyMock.mockResolvedValue({ wasNewCapture: true, applied: true })
    const second = await runPass({ body: SIX_ROWS, cursor: 2, applied: 3, rowCount: 6 })
    expect(second.reachedEof).toBe(true)
    expect(second.applied).toBe(6)
    expect(applyMock).toHaveBeenCalledTimes(3)
    expect(applyMock.mock.calls[0]![0]!.ehrId).toBe('4')
  })

  it('a repeated throw stays at the last committed cursor and is not counted as row_error', async () => {
    persistMock.mockReset().mockResolvedValue(undefined)
    applyMock.mockReset()
    applyMock
      .mockResolvedValueOnce({ wasNewCapture: true, applied: true })
      .mockRejectedValueOnce(new Error('missing T'))

    const first = await runPass({ body: THREE_ROWS, cursor: null })
    expect(first.lastProcessedRow).toBeNull()
    expect(first.rowErrors).toBe(0)
    expect(first.reachedEof).toBe(false)

    applyMock.mockReset()
    applyMock
      .mockResolvedValueOnce({ wasNewCapture: true, applied: true })
      .mockRejectedValueOnce(new Error('missing T'))
    persistMock.mockClear()

    const again = await runPass({ body: THREE_ROWS, cursor: null })
    expect(again.lastProcessedRow).toBeNull()
    expect(again.applied).toBe(0)
    expect(again.rowErrors).toBe(0)
    expect(persistMock.mock.calls.some((c) => c[2]?.importCursorRow === 1)).toBe(false)
  })
})
