import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityManager } from 'typeorm'
import type { CdrInboundDrop } from '../../../../entities/CdrInboundDrop'
import type { CdrInboundFile } from '../../../../entities/CdrInboundFile'
import { applyFeedRow } from '../applyFeedRow'
import type { FeedCandidate } from '../feedCandidates'
import { importPatientFeedFile } from '../importPatientFile'

vi.mock('../applyFeedRow', () => ({
  applyFeedRow: vi.fn(),
}))

const applyMock = vi.mocked(applyFeedRow)

function csv(lines: string[]): Readable {
  return Readable.from([lines.join('\n') + '\n'])
}

const PATIENT_CSV = [
  'practice_id,patient_id,patient_discarded_at',
  '1663,522376,not-a-timestamp',
]

function makeDs(): DataSource {
  const manager = {
    getRepository: () => ({ find: async () => [], findOne: async () => null, update: async () => ({}) }),
  } as unknown as EntityManager
  return {
    transaction: async (fn: (m: EntityManager) => Promise<unknown>) => fn(manager),
    createQueryRunner: () => ({
      connect: async () => {},
      startTransaction: async () => {},
      commitTransaction: async () => {},
      rollbackTransaction: async () => {},
      release: async () => {},
      isTransactionActive: true,
      manager,
    }),
  } as unknown as DataSource
}

describe('patient discarded_at parse', () => {
  it('garbage discarded_at is a row error and does not apply (no undelete)', async () => {
    applyMock.mockReset()
    const result = await importPatientFeedFile({
      dataSource: makeDs(),
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: {
        kind: 'patient',
        nightKey: '2026-09-08',
        windowFrom: new Date('2026-09-08T00:00:00.000Z'),
        drop: { deliveryId: '2026_09_08_04_01_56' } as CdrInboundDrop,
        file: {
          id: 3,
          slug: 'fileslug12345678901234567',
          splitS3Key: 'cdr/suno/split/1663/patient/2026_09_08_v1.csv',
          sunoPracticeId: '1663',
          rowCount: 1,
          importCursorRow: null,
          appliedRowCount: 0,
          deferredRowCount: 0,
          rowErrorCount: 0,
          importedAt: null,
        } as CdrInboundFile,
      } satisfies FeedCandidate,
      splitGet: {
        getObjectStreamByKey: async () => ({ body: csv(PATIENT_CSV), contentLength: 10 }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
      onApplied: async () => {},
    })
    expect(result.reachedEof).toBe(true)
    expect(result.rowErrors).toBe(1)
    expect(result.applied).toBe(0)
    expect(applyMock).not.toHaveBeenCalled()
  })

  it('foreign practice_id is a row error and does not apply or open the gate', async () => {
    applyMock.mockReset()
    const result = await importPatientFeedFile({
      dataSource: makeDs(),
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: {
        kind: 'patient',
        nightKey: '2026-09-08',
        windowFrom: new Date('2026-09-08T00:00:00.000Z'),
        drop: { deliveryId: '2026_09_08_04_01_56' } as CdrInboundDrop,
        file: {
          id: 3,
          slug: 'fileslug12345678901234567',
          splitS3Key: 'cdr/suno/split/1663/patient/2026_09_08_v1.csv',
          sunoPracticeId: '1663',
          rowCount: 1,
          importCursorRow: null,
          appliedRowCount: 0,
          deferredRowCount: 0,
          rowErrorCount: 0,
          importedAt: null,
        } as CdrInboundFile,
      } satisfies FeedCandidate,
      splitGet: {
        getObjectStreamByKey: async () => ({
          body: csv(['practice_id,patient_id', '4204,522376']),
          contentLength: 10,
        }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
      onApplied: async () => {},
    })
    expect(result.reachedEof).toBe(true)
    expect(result.rowErrors).toBe(1)
    expect(result.applied).toBe(0)
    expect(applyMock).not.toHaveBeenCalled()
    const { patientCsvGateShouldOpen } = await import('../../ingestGraph/fileWaits.js')
    expect(patientCsvGateShouldOpen(result.applied)).toBe(false)
  })

  it('empty practice_id is a row error and does not apply or open the gate', async () => {
    applyMock.mockReset()
    const result = await importPatientFeedFile({
      dataSource: makeDs(),
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: {
        kind: 'patient',
        nightKey: '2026-09-08',
        windowFrom: new Date('2026-09-08T00:00:00.000Z'),
        drop: { deliveryId: '2026_09_08_04_01_56' } as CdrInboundDrop,
        file: {
          id: 3,
          slug: 'fileslug12345678901234567',
          splitS3Key: 'cdr/suno/split/1663/patient/2026_09_08_v1.csv',
          sunoPracticeId: '1663',
          rowCount: 1,
          importCursorRow: null,
          appliedRowCount: 0,
          deferredRowCount: 0,
          rowErrorCount: 0,
          importedAt: null,
        } as CdrInboundFile,
      } satisfies FeedCandidate,
      splitGet: {
        getObjectStreamByKey: async () => ({
          body: csv(['practice_id,patient_id', ',522376']),
          contentLength: 10,
        }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
      onApplied: async () => {},
    })
    expect(result.reachedEof).toBe(true)
    expect(result.rowErrors).toBe(1)
    expect(result.applied).toBe(0)
    expect(applyMock).not.toHaveBeenCalled()
    const { patientCsvGateShouldOpen } = await import('../../ingestGraph/fileWaits.js')
    expect(patientCsvGateShouldOpen(result.applied)).toBe(false)
  })
})
