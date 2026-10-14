import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityManager } from 'typeorm'
import { CdrPatient } from '../../../../entities/CdrPatient'
import type { CdrInboundDrop } from '../../../../entities/CdrInboundDrop'
import type { CdrInboundFile } from '../../../../entities/CdrInboundFile'
import { applyFeedRow } from '../applyFeedRow'
import type { FeedCandidate } from '../feedCandidates'
import { importAppointmentFeedFile } from '../importAppointmentFile'

vi.mock('../applyFeedRow', () => ({
  applyFeedRow: vi.fn(),
}))

vi.mock('../../../../cdr/adapters/suno/sunoMetadataReferenceResolve', () => ({
  buildMetadataReferenceCache: async () => ({
    clinicByEhrId: new Map(),
    clinicByName: new Map(),
    staffByName: new Map(),
    appointmentTypeByName: new Map(),
    tagsByName: new Map(),
    planByName: new Map(),
    referralByName: new Map(),
    insurerByName: new Map(),
    locationTimeZoneById: new Map(),
  }),
  resolveAppointmentTypeName: () => undefined,
  resolveClinicId: () => undefined,
}))

const applyMock = vi.mocked(applyFeedRow)

function csv(lines: string[]): Readable {
  return Readable.from([lines.join('\n') + '\n'])
}

const APPT_CSV = [
  'practice_id,appointment_id,patient_id,clinic_id,appointment_date,appointment_start_time,appointment_end_time,appointment_updated_at',
  '1663,9001,522376,2358,10/03/2024,02:30 PM,03:00 PM,2025-02-03 16:47:36.070419+00:00',
]

function candidate(cursor: number | null): FeedCandidate {
  return {
    kind: 'appointment',
    nightKey: '2026-09-08',
    windowFrom: new Date('2026-09-08T00:00:00.000Z'),
    drop: { deliveryId: '2026_09_08_04_01_56' } as CdrInboundDrop,
    file: {
      id: 7,
      slug: 'fileslug12345678901234567',
      splitS3Key: 'cdr/suno/split/1663/appointment/2026_09_08_v1.csv',
      sunoPracticeId: '1663',
      rowCount: 1,
      importCursorRow: cursor,
      appliedRowCount: cursor == null ? 0 : 0,
      deferredRowCount: cursor == null ? 0 : 1,
      rowErrorCount: 0,
      unattachedRowCount: 0,
      importedAt: null,
    } as CdrInboundFile,
  }
}

function makeDs(patient: { id: number } | null): DataSource {
  const emptyFind = { find: async () => [], findOne: async () => null, update: async () => ({}) }
  const manager = {
    getRepository: (entity: { name?: string } | typeof CdrPatient) => {
      if (entity === CdrPatient) {
        return { findOne: async () => patient }
      }
      return emptyFind
    },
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

describe('appointment parent_row retry', () => {
  it('EOF with a missing parent defers; a re-walk with the patient present applies', async () => {
    applyMock.mockReset()
    applyMock.mockResolvedValue({ wasNewCapture: true, applied: true })

    const splitGet = {
      getObjectStreamByKey: async () => ({ body: csv(APPT_CSV), contentLength: 10 }),
    }

    const first = await importAppointmentFeedFile({
      dataSource: makeDs(null),
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: candidate(null),
      splitGet,
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
    })
    expect(first.reachedEof).toBe(true)
    expect(first.deferred).toBe(1)
    expect(first.applied).toBe(0)
    expect(applyMock).not.toHaveBeenCalled()

    const second = await importAppointmentFeedFile({
      dataSource: makeDs({ id: 44 }),
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: candidate(null),
      splitGet,
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
    })
    expect(second.reachedEof).toBe(true)
    expect(second.deferred).toBe(0)
    expect(second.applied).toBe(1)
    expect(applyMock).toHaveBeenCalledTimes(1)
    expect(applyMock.mock.calls[0]![0]!.captureKind).toBe('visit_feed')
  })

  it('resume-to-EOF keeps prefix deferred so the walker will not consume', async () => {
    applyMock.mockReset()
    applyMock.mockResolvedValue({ wasNewCapture: true, applied: true })
    const twoRows = [
      ...APPT_CSV,
      '1663,9002,522377,2358,10/03/2024,03:00 PM,03:30 PM,2025-02-03 16:47:36.070419+00:00',
    ]
    const suffix = await importAppointmentFeedFile({
      dataSource: makeDs({ id: 44 }),
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: {
        ...candidate(0),
        file: {
          ...candidate(0).file,
          rowCount: 2,
          appliedRowCount: 0,
          deferredRowCount: 1,
        } as CdrInboundFile,
      },
      splitGet: {
        getObjectStreamByKey: async () => ({ body: csv(twoRows), contentLength: 10 }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
    })
    expect(suffix.reachedEof).toBe(true)
    expect(suffix.deferred).toBe(1)
    expect(suffix.applied).toBe(1)
  })

  it('a cursor at EOF would skip the deferred row — re-walk requires a null cursor', async () => {
    applyMock.mockReset()
    applyMock.mockResolvedValue({ wasNewCapture: true, applied: true })
    const stuck = await importAppointmentFeedFile({
      dataSource: makeDs({ id: 44 }),
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: candidate(0),
      splitGet: {
        getObjectStreamByKey: async () => ({ body: csv(APPT_CSV), contentLength: 10 }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
    })
    expect(stuck.reachedEof).toBe(true)
    expect(stuck.applied).toBe(0)
    expect(applyMock).not.toHaveBeenCalled()
  })

  it('blank patient_id is unattached, not a row error or defer', async () => {
    applyMock.mockReset()
    const result = await importAppointmentFeedFile({
      dataSource: makeDs({ id: 44 }),
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: candidate(null),
      splitGet: {
        getObjectStreamByKey: async () => ({
          body: csv([
            APPT_CSV[0]!,
            '1663,9001,,2358,10/03/2024,02:30 PM,03:00 PM,2025-02-03 16:47:36.070419+00:00',
          ]),
          contentLength: 10,
        }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
    })
    expect(result.reachedEof).toBe(true)
    expect(result.unattached).toBe(1)
    expect(result.deferred).toBe(0)
    expect(result.rowErrors).toBe(0)
    expect(result.applied).toBe(0)
    expect(applyMock).not.toHaveBeenCalled()
  })

  it('non-numeric patient_id is unattached, not a row error or defer', async () => {
    applyMock.mockReset()
    const result = await importAppointmentFeedFile({
      dataSource: makeDs({ id: 44 }),
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: candidate(null),
      splitGet: {
        getObjectStreamByKey: async () => ({
          body: csv([
            APPT_CSV[0]!,
            '1663,9001,abc,2358,10/03/2024,02:30 PM,03:00 PM,2025-02-03 16:47:36.070419+00:00',
          ]),
          contentLength: 10,
        }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
    })
    expect(result.reachedEof).toBe(true)
    expect(result.unattached).toBe(1)
    expect(result.deferred).toBe(0)
    expect(result.rowErrors).toBe(0)
    expect(applyMock).not.toHaveBeenCalled()
  })

  it('foreign practice_id is a row error and does not apply', async () => {
    applyMock.mockReset()
    const result = await importAppointmentFeedFile({
      dataSource: makeDs({ id: 44 }),
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: candidate(null),
      splitGet: {
        getObjectStreamByKey: async () => ({
          body: csv([
            APPT_CSV[0]!,
            '4204,9001,522376,2358,10/03/2024,02:30 PM,03:00 PM,2025-02-03 16:47:36.070419+00:00',
          ]),
          contentLength: 10,
        }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
    })
    expect(result.reachedEof).toBe(true)
    expect(result.rowErrors).toBe(1)
    expect(result.applied).toBe(0)
    expect(applyMock).not.toHaveBeenCalled()
  })
})
