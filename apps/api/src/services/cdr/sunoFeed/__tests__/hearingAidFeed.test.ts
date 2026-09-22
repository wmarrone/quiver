import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { projectCdrPatientDeviceFromSunoV1 } from '../../../../cdr/adapters/suno/sunoDeviceProjections'
import { CdrInboundFile } from '../../../../entities/CdrInboundFile'
import { CdrInvoice } from '../../../../entities/CdrInvoice'
import { CdrLineItem } from '../../../../entities/CdrLineItem'
import { CdrPatient } from '../../../../entities/CdrPatient'
import { CdrPatientDevice } from '../../../../entities/CdrPatientDevice'
import { upsertCdrSourceCapture } from '../../CdrCaptureUpsert'
import { kindsCountedTowardInProgressFeed } from '../../billingRemapGate'
import { applyHearingAidFeedRow, resolveInvoiceIdForOrg } from '../applyHearingAidFeedRow'
import type { FeedCandidate } from '../feedCandidates'
import { isDispatchKind, isFeedImportCandidateRow } from '../feedCandidates'
import { importHearingAidFeedFile } from '../importHearingAidFile'
import { hashSunoHearingAidFeedRow } from '../feedHash'
import { shouldAgeHearingAidWindowFromNightKey } from '../feedImportResult'
import {
  isHearingAidProjectError,
  projectHearingAidFeedRow,
} from '../projectHearingAidFeed'

vi.mock('../../CdrCaptureUpsert', () => ({
  upsertCdrSourceCapture: vi.fn(async () => ({ captureId: 'cap-ha', wasNew: true })),
}))

const captureMock = vi.mocked(upsertCdrSourceCapture)

const HA_HEADERS = [
  'Practice Id',
  'Product Id',
  'Patient Id',
  'Has Sale',
  'Sale Id',
  'Sale Item Id',
  'Discarded At',
  'Is Active',
  'Is In Use',
  'Serial Number',
  'Hearing Aid',
  'Ear',
]

function fields(overrides: Partial<Record<string, string>> = {}): string[] {
  const row: Record<string, string> = {
    'Practice Id': '1663',
    'Product Id': '452560',
    'Patient Id': '441094',
    'Has Sale': 'false',
    'Sale Id': '',
    'Sale Item Id': '',
    'Discarded At': '',
    'Is Active': 'true',
    'Is In Use': 'true',
    'Serial Number': '241757767',
    'Hearing Aid': 'Starkey Demo',
    'Ear': 'R',
    ...overrides,
  }
  return HA_HEADERS.map((h) => row[h] ?? '')
}

describe('hearing_aid dispatch', () => {
  it('is a candidate iff drop+file ok', () => {
    expect(isDispatchKind('hearing_aid')).toBe(true)
    expect(
      isFeedImportCandidateRow({
        kind: 'hearing_aid',
        fileStatus: 'ok',
        dropStatus: 'ok',
        importStatus: null,
      }),
    ).toBe(true)
    expect(
      isFeedImportCandidateRow({
        kind: 'hearing_aid',
        fileStatus: 'ok',
        dropStatus: 'failed',
        importStatus: null,
      }),
    ).toBe(false)
    expect(
      isFeedImportCandidateRow({
        kind: 'hearing_aid',
        fileStatus: 'ok',
        dropStatus: 'ok',
        importStatus: 'consumed',
      }),
    ).toBe(false)
  })
})

describe('projectHearingAidFeedRow', () => {
  it('writes unique columns and does not write serial, model, or ear', () => {
    const incoming = projectHearingAidFeedRow(HA_HEADERS, fields())
    expect(isHearingAidProjectError(incoming)).toBe(false)
    if (isHearingAidProjectError(incoming)) return
    expect(incoming.ehrId).toBe('452560')
    expect(incoming.patientEhrId).toBe('441094')
    expect(incoming.hasSale).toBe(false)
    expect(incoming.isActive).toBe(true)
    expect(incoming.isInUse).toBe(true)
    expect(incoming.discardedAt).toBeNull()
    expect(incoming).not.toHaveProperty('serialNumber')
    expect(incoming).not.toHaveProperty('model')
    expect(incoming).not.toHaveProperty('ear')
    expect(incoming.saleEhrId).toBeUndefined()
  })

  it('treats empty Has Sale plus populated Sale Id as an attach', () => {
    const incoming = projectHearingAidFeedRow(
      HA_HEADERS,
      fields({ 'Has Sale': '', 'Sale Id': '9001' }),
    )
    expect(isHearingAidProjectError(incoming)).toBe(false)
    if (isHearingAidProjectError(incoming)) return
    expect(incoming.hasSale).toBeUndefined()
    expect(incoming.saleEhrId).toBe('9001')
  })

  it('errors when Has Sale is true and both sale ids are empty', () => {
    const incoming = projectHearingAidFeedRow(HA_HEADERS, fields({ 'Has Sale': 'true' }))
    expect(incoming).toEqual({ error: 'has_sale_ids' })
  })

  it('errors on practice-id mismatch at the importer (projector still returns identity)', () => {
    const incoming = projectHearingAidFeedRow(
      HA_HEADERS,
      fields({ 'Practice Id': '4204' }),
    )
    expect(isHearingAidProjectError(incoming)).toBe(false)
  })

  it('errors on nonempty unparseable boolean or discarded_at', () => {
    expect(projectHearingAidFeedRow(HA_HEADERS, fields({ 'Is Active': 'maybe' }))).toEqual({
      error: 'boolean',
    })
    expect(projectHearingAidFeedRow(HA_HEADERS, fields({ 'Discarded At': 'not-a-date' }))).toEqual({
      error: 'discarded_at',
    })
  })
})

describe('hearing_aid hash', () => {
  it('identical unique columns are a no-op replay; Discarded At changes the hash', () => {
    const a = hashSunoHearingAidFeedRow(HA_HEADERS, fields())
    const b = hashSunoHearingAidFeedRow(HA_HEADERS, fields({ 'Serial Number': 'OTHER' }))
    expect(a.hex).toBe(b.hex)
    const discarded = hashSunoHearingAidFeedRow(
      HA_HEADERS,
      fields({ 'Discarded At': '2026-09-09T00:00:00+00:00' }),
    )
    expect(discarded.hex).not.toBe(a.hex)
  })
})

describe('hearing_aid aging and lease', () => {
  it('does not age HA from the night key, including after the first importing persist', () => {
    expect(shouldAgeHearingAidWindowFromNightKey({ importStatus: null })).toBe(false)
    expect(shouldAgeHearingAidWindowFromNightKey({ importStatus: 'importing' })).toBe(false)
  })

  it('excludes hearing_aid from the in-progress lease while remap stamp is null', () => {
    expect(kindsCountedTowardInProgressFeed(null)).not.toContain('hearing_aid')
    expect(kindsCountedTowardInProgressFeed(new Date('2026-09-11T00:00:00.000Z'))).toContain(
      'hearing_aid',
    )
  })
})

describe('API harvest must not clear CSV-owned device fields', () => {
  it('omits deactivatedAt when returned_at is empty even if is_active is false', () => {
    const partial = projectCdrPatientDeviceFromSunoV1({
      id: 452560,
      serial_number: '241757767',
      is_active: false,
    })
    expect(partial).not.toHaveProperty('deactivatedAt')
    expect(partial.serialNumber).toBe('241757767')
  })

  it('sets deactivatedAt only from a parseable returned_at', () => {
    const partial = projectCdrPatientDeviceFromSunoV1({
      id: 452560,
      is_active: false,
      returned_at: '2024-06-01T12:00:00Z',
    })
    expect(partial.deactivatedAt?.toISOString()).toBe('2024-06-01T12:00:00.000Z')
  })

})

function deviceManager(opts: {
  device?: Record<string, unknown> | null
  invoice?: { id: string; orgId: number; ehrId: string } | null
  line?: { id: string; orgId: number; ehrId: string } | null
  captureWasNew?: boolean
}) {
  const saved: Record<string, unknown>[] = []
  captureMock.mockResolvedValue({
    captureId: 'cap-ha',
    wasNew: opts.captureWasNew !== false,
  })
  const manager = {
    getRepository: (entity: { name?: string }) => {
      const name = typeof entity === 'function' ? entity.name : String(entity)
      if (name === CdrPatientDevice.name) {
        return {
          findOne: async () => opts.device ?? null,
          create: (row: Record<string, unknown>) => row,
          save: async (row: Record<string, unknown>) => {
            saved.push(row)
            return row
          },
        }
      }
      if (name === CdrInvoice.name) {
        return {
          findOne: async ({
            where,
          }: {
            where: { orgId: number; ehrId: string }
          }) => {
            if (opts.invoice == null) return null
            if (opts.invoice.orgId !== where.orgId || opts.invoice.ehrId !== where.ehrId) {
              return null
            }
            return opts.invoice
          },
        }
      }
      if (name === CdrLineItem.name) {
        return {
          findOne: async ({
            where,
          }: {
            where: { orgId: number; ehrId: string }
          }) => {
            if (opts.line == null) return null
            if (opts.line.orgId !== where.orgId || opts.line.ehrId !== where.ehrId) {
              return null
            }
            return opts.line
          },
        }
      }
      return { findOne: async () => null }
    },
  }
  return { manager: manager as never, saved }
}

describe('applyHearingAidFeedRow', () => {
  it('overlays unique columns on an existing device and does not re-parent or steal sourceCaptureId', async () => {
    const existing = {
      id: 9,
      orgId: 1,
      ehrSystem: 1,
      ehrId: '452560',
      patientId: 77,
      serialNumber: 'API-SERIAL',
      model: 'API-MODEL',
      ear: 2,
      sourceCaptureId: 'api-cap',
      hasSale: null,
    }
    const { manager, saved } = deviceManager({ device: existing })
    const incoming = projectHearingAidFeedRow(HA_HEADERS, fields({ 'Has Sale': 'false' }))
    expect(isHearingAidProjectError(incoming)).toBe(false)
    if (isHearingAidProjectError(incoming)) return
    const result = await applyHearingAidFeedRow({
      manager,
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      patientId: 99,
      invoiceId: null,
      lineItemId: null,
      hash: { hex: 'aa', hashVersion: 1 },
      rawPayload: {},
      incoming,
    })
    expect(result.applied).toBe(true)
    expect(saved[0]?.patientId).toBe(77)
    expect(saved[0]?.sourceCaptureId).toBe('api-cap')
    expect(saved[0]?.serialNumber).toBe('API-SERIAL')
    expect(saved[0]?.hasSale).toBe(false)
    expect(saved[0]?.invoiceId).toBeNull()
    expect(saved[0]).not.toHaveProperty('deactivatedAt')
  })

  it('applies a later window Discarded At onto the device', async () => {
    const existing = {
      id: 9,
      orgId: 1,
      ehrSystem: 1,
      ehrId: '452560',
      patientId: 77,
      discardedAt: null,
    }
    const { manager, saved } = deviceManager({ device: existing })
    const incoming = projectHearingAidFeedRow(
      HA_HEADERS,
      fields({ 'Discarded At': '2026-09-09T00:00:00+00:00' }),
    )
    expect(isHearingAidProjectError(incoming)).toBe(false)
    if (isHearingAidProjectError(incoming)) return
    expect(incoming.discardedAt?.toISOString()).toBe('2026-09-09T00:00:00.000Z')
    await applyHearingAidFeedRow({
      manager,
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      patientId: 77,
      invoiceId: null,
      lineItemId: null,
      hash: { hex: 'disc', hashVersion: 1 },
      rawPayload: {},
      incoming,
    })
    expect((saved[0]?.discardedAt as Date).toISOString()).toBe('2026-09-09T00:00:00.000Z')
  })

  it('thin-inserts when the patient exists and the device does not', async () => {
    const { manager, saved } = deviceManager({ device: null })
    const incoming = projectHearingAidFeedRow(HA_HEADERS, fields())
    expect(isHearingAidProjectError(incoming)).toBe(false)
    if (isHearingAidProjectError(incoming)) return
    await applyHearingAidFeedRow({
      manager,
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      patientId: 77,
      invoiceId: null,
      lineItemId: null,
      hash: { hex: 'bb', hashVersion: 1 },
      rawPayload: {},
      incoming,
    })
    expect(saved[0]).toMatchObject({
      orgId: 1,
      ehrSystem: 1,
      ehrId: '452560',
      patientId: 77,
      sourceCaptureId: 'cap-ha',
      hasSale: false,
    })
    expect(saved[0]).not.toHaveProperty('serialNumber')
    expect(saved[0]).not.toHaveProperty('model')
    expect(saved[0]).not.toHaveProperty('ear')
  })

  it('is a no-op when the capture hash already exists', async () => {
    const { manager, saved } = deviceManager({ device: { id: 1 }, captureWasNew: false })
    const incoming = projectHearingAidFeedRow(HA_HEADERS, fields())
    expect(isHearingAidProjectError(incoming)).toBe(false)
    if (isHearingAidProjectError(incoming)) return
    const result = await applyHearingAidFeedRow({
      manager,
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      patientId: 77,
      invoiceId: null,
      lineItemId: null,
      hash: { hex: 'same', hashVersion: 1 },
      rawPayload: {},
      incoming,
    })
    expect(result).toEqual({ wasNewCapture: false, applied: false })
    expect(saved).toHaveLength(0)
  })

  it('leaves invoice/line FKs null when a surviving hearing_aid_feed capture hash-skips', async () => {
    const device = {
      id: 9,
      orgId: 1,
      ehrSystem: 1,
      ehrId: '452560',
      patientId: 77,
      invoiceId: null,
      lineItemId: null,
    }
    const { manager, saved } = deviceManager({ device, captureWasNew: false })
    const incoming = projectHearingAidFeedRow(
      HA_HEADERS,
      fields({ 'Has Sale': 'true', 'Sale Id': '9001', 'Sale Item Id': '555' }),
    )
    expect(isHearingAidProjectError(incoming)).toBe(false)
    if (isHearingAidProjectError(incoming)) return
    const result = await applyHearingAidFeedRow({
      manager,
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      patientId: 77,
      invoiceId: 'new-inv',
      lineItemId: 'new-line',
      hash: { hex: 'same', hashVersion: 1 },
      rawPayload: {},
      incoming,
    })
    expect(result.applied).toBe(false)
    expect(saved).toHaveLength(0)
    expect(device.lineItemId).toBeNull()
    expect(device.invoiceId).toBeNull()
  })

  it('relinks invoice/line FKs after the hearing_aid_feed capture is deleted', async () => {
    const device = {
      id: 9,
      orgId: 1,
      ehrSystem: 1,
      ehrId: '452560',
      patientId: 77,
      invoiceId: null,
      lineItemId: null,
    }
    const { manager, saved } = deviceManager({ device, captureWasNew: true })
    const incoming = projectHearingAidFeedRow(
      HA_HEADERS,
      fields({ 'Has Sale': 'true', 'Sale Id': '9001', 'Sale Item Id': '555' }),
    )
    expect(isHearingAidProjectError(incoming)).toBe(false)
    if (isHearingAidProjectError(incoming)) return
    const result = await applyHearingAidFeedRow({
      manager,
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      patientId: 77,
      invoiceId: 'new-inv',
      lineItemId: 'new-line',
      hash: { hex: 'same', hashVersion: 1 },
      rawPayload: {},
      incoming,
    })
    expect(result.applied).toBe(true)
    expect(saved[0]?.invoiceId).toBe('new-inv')
    expect(saved[0]?.lineItemId).toBe('new-line')
  })

  it('does not attach a cross-org Sale Id', async () => {
    const { manager } = deviceManager({
      invoice: { id: 'other-inv', orgId: 99, ehrId: '9001' },
    })
    expect(await resolveInvoiceIdForOrg(manager, 1, 1, '9001')).toBeNull()
  })

  it('attaches same-org Sale Id', async () => {
    const { manager } = deviceManager({
      invoice: { id: 'inv-1', orgId: 1, ehrId: '9001' },
    })
    expect(await resolveInvoiceIdForOrg(manager, 1, 1, '9001')).toBe('inv-1')
  })
})

function haCsv(rows: string[][]): Readable {
  return Readable.from([HA_HEADERS.join(',') + '\n', ...rows.map((r) => r.join(',') + '\n')])
}

function importDs(opts: {
  patient?: { id: number } | null
  invoice?: { id: string } | null
  line?: { id: string } | null
  device?: Record<string, unknown> | null
  devices?: Record<string, unknown>[]
}) {
  let active = false
  const saved: Record<string, unknown>[] = []
  let deviceBulkWrites = 0
  const deviceRows =
    opts.devices ?? (opts.device != null ? [opts.device] : [])
  captureMock.mockResolvedValue({ captureId: 'cap-ha', wasNew: true })
  const manager = {
    getRepository: (entity: { name?: string }) => {
      const name = typeof entity === 'function' ? entity.name : String(entity)
      if (name === CdrPatient.name) {
        return { findOne: async () => opts.patient ?? null }
      }
      if (name === CdrInvoice.name) {
        return { findOne: async () => opts.invoice ?? null }
      }
      if (name === CdrLineItem.name) {
        return { findOne: async () => opts.line ?? null }
      }
      if (name === CdrPatientDevice.name) {
        return {
          find: async () => deviceRows,
          findOne: async ({ where }: { where?: { ehrId?: string } } = {}) => {
            if (opts.devices == null && opts.device !== undefined) {
              return opts.device
            }
            if (where?.ehrId == null) return deviceRows[0] ?? null
            return deviceRows.find((row) => row.ehrId === where.ehrId) ?? null
          },
          create: (row: Record<string, unknown>) => row,
          save: async (row: Record<string, unknown>) => {
            saved.push(row)
            return row
          },
          update: async () => {
            deviceBulkWrites += 1
            return {}
          },
          createQueryBuilder: () => {
            deviceBulkWrites += 1
            return {
              update() {
                return this
              },
              set() {
                return this
              },
              where() {
                return this
              },
              execute: async () => ({}),
            }
          },
        }
      }
      if (name === CdrInboundFile.name) {
        return { update: async () => ({}) }
      }
      return { findOne: async () => null, update: async () => ({}) }
    },
  }
  const qr = {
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
  }
  return {
    saved,
    get deviceBulkWrites() {
      return deviceBulkWrites
    },
    dataSource: {
      createQueryRunner: () => qr,
      transaction: async (fn: (m: typeof manager) => Promise<void>) => fn(manager),
    } as never,
  }
}

const haFile = {
  id: 11,
  slug: 'fileha0012345678901234',
  sunoPracticeId: '1663',
  splitS3Key: 'cdr/suno/split/1663/hearing_aid/2026_09_04.csv',
  rowCount: 1,
  importCursorRow: null,
  appliedRowCount: 0,
  deferredRowCount: 0,
  rowErrorCount: 0,
} as CdrInboundFile

function candidate(): FeedCandidate {
  return {
    kind: 'hearing_aid',
    nightKey: '2026-09-04',
    windowFrom: new Date('2026-09-04T00:00:00.000Z'),
    drop: { deliveryId: '2026_09_04_04_02_40' },
    file: haFile,
  } as FeedCandidate
}

describe('importHearingAidFeedFile row fate', () => {
  it('counts empty or unparseable Patient Id as a row error, not a defer', async () => {
    const { dataSource } = importDs({ patient: { id: 77 } })
    const result = await importHearingAidFeedFile({
      dataSource,
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: candidate(),
      splitGet: {
        getObjectStreamByKey: async () => ({
          body: haCsv([fields({ 'Patient Id': '' })]),
          contentLength: 1,
        }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
    })
    expect(result.rowErrors).toBe(1)
    expect(result.deferred).toBe(0)
    expect(result.reachedEof).toBe(true)
  })

  it('defers when the patient is missing', async () => {
    const { dataSource } = importDs({ patient: null })
    const result = await importHearingAidFeedFile({
      dataSource,
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: candidate(),
      splitGet: {
        getObjectStreamByKey: async () => ({
          body: haCsv([fields()]),
          contentLength: 1,
        }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
    })
    expect(result.deferred).toBe(1)
    expect(result.applied).toBe(0)
    expect(result.reachedEof).toBe(true)
  })

  it('defers when Sale Item Id is present and the line is missing', async () => {
    const { dataSource } = importDs({ patient: { id: 77 }, line: null })
    const result = await importHearingAidFeedFile({
      dataSource,
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: candidate(),
      splitGet: {
        getObjectStreamByKey: async () => ({
          body: haCsv([fields({ 'Sale Item Id': '555' })]),
          contentLength: 1,
        }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
    })
    expect(result.deferred).toBe(1)
    expect(result.applied).toBe(0)
  })

  it('does not tombstone a device absent from tonight’s file', async () => {
    const present = {
      id: 9,
      orgId: 1,
      ehrSystem: 1,
      ehrId: '452560',
      patientId: 77,
      discardedAt: null,
      deactivatedAt: null,
    }
    const absent = {
      id: 10,
      orgId: 1,
      ehrSystem: 1,
      ehrId: '999',
      patientId: 77,
      discardedAt: null,
      deactivatedAt: null,
    }
    const { dataSource, saved, deviceBulkWrites } = importDs({
      patient: { id: 77 },
      devices: [present, absent],
    })
    const result = await importHearingAidFeedFile({
      dataSource,
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: candidate(),
      splitGet: {
        getObjectStreamByKey: async () => ({
          body: haCsv([fields()]),
          contentLength: 1,
        }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
    })
    expect(result.reachedEof).toBe(true)
    expect(result.applied).toBe(1)
    expect(absent.discardedAt).toBeNull()
    expect(absent.deactivatedAt).toBeNull()
    expect(saved.some((row) => row.ehrId === '999')).toBe(false)
    expect(deviceBulkWrites).toBe(0)
  })

  it('applies a demo row (Has Sale false, both ids empty) including thin insert', async () => {
    const { dataSource, saved } = importDs({ patient: { id: 77 }, device: null })
    const result = await importHearingAidFeedFile({
      dataSource,
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: candidate(),
      splitGet: {
        getObjectStreamByKey: async () => ({
          body: haCsv([fields()]),
          contentLength: 1,
        }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
    })
    expect(result.applied).toBe(1)
    expect(saved[0]?.patientId).toBe(77)
    expect(saved[0]?.hasSale).toBe(false)
    expect(saved[0]).not.toHaveProperty('serialNumber')
  })

  it('counts a practice-id mismatch as a row error', async () => {
    const { dataSource } = importDs({ patient: { id: 77 } })
    const result = await importHearingAidFeedFile({
      dataSource,
      orgId: 1,
      ehrSystem: 1,
      runId: '1',
      candidate: candidate(),
      splitGet: {
        getObjectStreamByKey: async () => ({
          body: haCsv([fields({ 'Practice Id': '4204' })]),
          contentLength: 1,
        }),
      },
      deadlineMs: Date.now() + 60_000,
      onHeartbeat: async () => {},
    })
    expect(result.rowErrors).toBe(1)
    expect(result.applied).toBe(0)
  })
})
