import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityManager } from 'typeorm'
import type { CdrInboundDrop } from '../../../../entities/CdrInboundDrop'
import type { CdrInboundFile } from '../../../../entities/CdrInboundFile'
import { applyCsvOnlyFeedRow } from '../applyCsvOnlyFeedRow'
import type { FeedCandidate } from '../feedCandidates'
import type * as FeedImportConstants from '../feedImportConstants'
import { importBillingFeedFile } from '../importBillingFeedFile'
import { persistFileProgress } from '../persistFileProgress'

vi.mock('../applyCsvOnlyFeedRow', () => ({
  applyCsvOnlyFeedRow: vi.fn(),
}))

vi.mock('../persistFileProgress', () => ({
  persistFileProgress: vi.fn(),
}))

vi.mock('../feedImportConstants', async (importOriginal) => {
  const actual = await importOriginal<typeof FeedImportConstants>()
  return { ...actual, FEED_IMPORT_CHUNK_SIZE: 3 }
})

const applyMock = vi.mocked(applyCsvOnlyFeedRow)
const persistMock = vi.mocked(persistFileProgress)

function csv(lines: string[]): Readable {
  return Readable.from([lines.join('\n') + '\n'])
}

const SALE_HEADER =
  'practice_id,sale_id,patient_id,status,sale_updated_at,sale_discarded_at'
const THREE_ROWS = [
  SALE_HEADER,
  '1663,1,501,Completed,2026-09-04T04:00:00+00:00,',
  '1663,2,501,Completed,2026-09-04T04:00:00+00:00,',
  '1663,3,501,Completed,2026-09-04T04:00:00+00:00,',
]

function candidate(cursor: number | null, applied = 0, rowCount = 3): FeedCandidate {
  return {
    kind: 'sale',
    nightKey: '2026-09-08',
    windowFrom: new Date('2026-09-08T00:00:00.000Z'),
    drop: { deliveryId: '2026_09_08_04_01_56' } as CdrInboundDrop,
    file: {
      id: 4,
      slug: 'saleslug1234567890123456789',
      splitS3Key: 'cdr/suno/split/1663/sale/2026_09_08_v1.csv',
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
  const qb: Record<string, unknown> = {}
  const self = () => qb
  qb.select = vi.fn(self)
  qb.addSelect = vi.fn(self)
  qb.where = vi.fn(self)
  qb.andWhere = vi.fn(self)
  qb.getRawMany = vi.fn(async () => [])
  const manager = {
    getRepository: () => ({
      find: async () => [],
      findOne: async () => ({ id: 1 }),
      update: async () => ({}),
      createQueryBuilder: () => qb,
    }),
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

async function runPass(opts: { body: string[]; cursor: number | null; applied?: number }) {
  return importBillingFeedFile({
    dataSource: makeDs(),
    orgId: 1,
    ehrSystem: 1,
    runId: '1',
    candidate: candidate(opts.cursor, opts.applied ?? 0, opts.body.length - 1),
    kind: 'sale',
    splitGet: {
      getObjectStreamByKey: async () => ({ body: csv(opts.body), contentLength: 10 }),
    },
    deadlineMs: Date.now() + 60_000,
    onHeartbeat: async () => {},
  })
}

describe('sale chunk rollback', () => {
  it('thrown apply does not advance the committed cursor', async () => {
    applyMock.mockReset()
    persistMock.mockReset().mockResolvedValue(undefined)
    applyMock
      .mockResolvedValueOnce({ wasNewCapture: true, applied: true })
      .mockResolvedValueOnce({ wasNewCapture: true, applied: true })
      .mockRejectedValueOnce(new Error('apply failed'))

    const first = await runPass({ body: THREE_ROWS, cursor: null })
    expect(first.reachedEof).toBe(false)
    expect(first.lastProcessedRow).toBeNull()
    expect(first.applied).toBe(0)
    expect(first.rowErrors).toBe(0)
    expect(persistMock.mock.calls.some((c) => c[2]?.importCursorRow === 2)).toBe(false)
  })

  it('foreign practice_id is a row error and does not apply', async () => {
    applyMock.mockReset()
    persistMock.mockReset().mockResolvedValue(undefined)
    const result = await runPass({
      body: [SALE_HEADER, '4204,1,501,Completed,2026-09-04T04:00:00+00:00,'],
      cursor: null,
    })
    expect(result.reachedEof).toBe(true)
    expect(result.rowErrors).toBe(1)
    expect(result.applied).toBe(0)
    expect(applyMock).not.toHaveBeenCalled()
  })
})
