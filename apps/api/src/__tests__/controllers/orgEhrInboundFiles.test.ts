import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { ORG_TYPE_BY_KEY, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { createOrgEhrConnectionController } from '../../controllers/orgEhrConnectionController'
import { CdrInboundFile } from '../../entities/CdrInboundFile'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrPayment } from '../../entities/CdrPayment'
import { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import type { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import type { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import { testPrincipal } from '../testPrincipal'

vi.mock('../../services/cdr/CdrHarvestService', () => ({
  CdrHarvestService: class {
    runHarvest = vi.fn()
  },
}))
vi.mock('../../services/cdr/CdrBillingCsvImportService', () => ({
  CdrBillingCsvImportService: class {
    runImport = vi.fn()
  },
}))
vi.mock('../../services/cdr/CdrPaymentsCsvImportService', () => ({
  CdrPaymentsCsvImportService: class {
    runImport = vi.fn()
  },
}))
vi.mock('../../services/cdr/CdrNoahKbExportImportService', () => ({
  CdrNoahKbExportImportService: class {
    runImport = vi.fn()
  },
}))

const next = vi.fn()
const audPracticeType = ORG_TYPE_BY_KEY.get('aud_practice')!.code

function makeRes(): Response {
  return {
    status: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
    type: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    end: vi.fn().mockReturnThis(),
  } as unknown as Response
}

function makeReq(opts: { slug?: string; audit?: { log: ReturnType<typeof vi.fn> } }): Request {
  return {
    params: { slug: opts.slug ?? 'acme' },
    body: {},
    audit: opts.audit ?? { log: vi.fn().mockResolvedValue(undefined) },
    principal: testPrincipal({
      userId: 1,
      orgId: 1,
      isAdmin: true,
      orgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
    }),
  } as unknown as Request
}

function practiceOrg(overrides: { ehrPracticeId?: string | null } = {}) {
  return {
    id: 2,
    slug: 'acme',
    type: audPracticeType,
    ehrSystem: 1,
    ehrPracticeId: overrides.ehrPracticeId === undefined ? 'p' : overrides.ehrPracticeId,
  }
}

function baseConnection(): OrgEhrConnection {
  return Object.assign(new OrgEhrConnection(), {
    id: 9,
    slug: 'conn1',
    orgId: 2,
    patientCsvImportedAt: new Date('2026-08-20T00:00:00.000Z'),
    billingIdsRemappedAt: new Date('2026-09-11T00:00:00.000Z'),
  })
}

function fileRow(overrides: {
  slug: string
  kind: string
  importStatus?: string | null
  dropStatus?: string
  failureReason?: string | null
  deliveryId?: string
  receivedAt?: Date
  id?: number
}) {
  return {
    id: overrides.id ?? 1,
    slug: overrides.slug,
    kind: overrides.kind,
    status: 'ok',
    importStatus: overrides.importStatus ?? null,
    rowCount: 4,
    appliedRowCount: overrides.importStatus === 'consumed' ? 4 : null,
    deferredRowCount: overrides.importStatus === 'consumed' ? 0 : null,
    rowErrorCount: overrides.importStatus === 'consumed' ? 0 : null,
    importCursorRow: null,
    minSourceUpdatedAt: null,
    maxSourceUpdatedAt: null,
    importedAt: overrides.importStatus === 'consumed' ? new Date('2026-09-15T08:00:00.000Z') : null,
    createdAt: new Date('2026-09-15T06:00:00.000Z'),
    drop: {
      status: overrides.dropStatus ?? 'ok',
      failureReason: overrides.failureReason ?? null,
      deliveryId: overrides.deliveryId ?? '2026_09_15_02_00_00',
      receivedAt: overrides.receivedAt ?? new Date('2026-09-15T02:00:00.000Z'),
    },
  }
}

function listQb(opts: {
  open: unknown[]
  consumed: unknown[]
  consumedCount?: number
  capture?: { where: Array<{ clause: string; params?: unknown }> }
}) {
  let calls = 0
  return () => {
    calls += 1
    const qb = {
      innerJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockImplementation((clause: string, params?: unknown) => {
        opts.capture?.where.push({ clause, params })
        return qb
      }),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([]),
      getCount: vi.fn().mockResolvedValue(0),
    }
    if (calls === 1) qb.getMany.mockResolvedValue(opts.open)
    if (calls === 2) qb.getCount.mockResolvedValue(opts.consumedCount ?? opts.consumed.length)
    if (calls >= 3) qb.getMany.mockResolvedValue(opts.consumed)
    return qb
  }
}

function buildDs(opts: {
  org?: ReturnType<typeof practiceOrg>
  connection?: OrgEhrConnection | null
  open?: unknown[]
  consumed?: unknown[]
  consumedCount?: number
  capture?: { where: Array<{ clause: string; params?: unknown }> }
}): DataSource {
  const createQueryBuilder = listQb({
    open: opts.open ?? [],
    consumed: opts.consumed ?? [],
    consumedCount: opts.consumedCount,
    capture: opts.capture,
  })
  return {
    getRepository: (entity: unknown) => {
      if (entity === Org) {
        return { findOne: vi.fn().mockResolvedValue(opts.org ?? practiceOrg()) }
      }
      if (entity === OrgEhrConnection) {
        return { findOne: vi.fn().mockResolvedValue(opts.connection ?? baseConnection()) }
      }
      if (entity === CdrIngestionRun) {
        return { findOne: vi.fn().mockResolvedValue(null), count: vi.fn().mockResolvedValue(0) }
      }
      if (entity === CdrInboundFile) {
        return { createQueryBuilder }
      }
      if (entity === CdrInvoice || entity === CdrLineItem || entity === CdrPayment) {
        return { count: vi.fn().mockResolvedValue(0) }
      }
      throw new Error(`unexpected ${String(entity)}`)
    },
  } as unknown as DataSource
}

function controller(ds: DataSource) {
  return createOrgEhrConnectionController({
    dataSource: ds,
    encryptedFields: {} as EncryptedFieldService,
    platformSettings: {
      getAutoSyncIntervalMinutes: async () => 240,
    } as PlatformSettingsService,
  })
}

describe('orgEhrConnectionController listInboundFiles', () => {
  it('returns empty when the org is unbound', async () => {
    const c = controller(buildDs({ org: practiceOrg({ ehrPracticeId: null }) }))
    const res = makeRes()
    const audit = { log: vi.fn().mockResolvedValue(undefined) }
    await c.listInboundFiles(makeReq({ audit }), res, next)
    expect(res.json).toHaveBeenCalledWith({ files: [], truncated: false, listedCount: 0 })
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'cdr_inbound_file.list',
        details: expect.objectContaining({ practiceId: null, count: 0 }),
      }),
      expect.anything(),
    )
  })

  it('scopes inbound-file queries to the claimed Suno practice id', async () => {
    const capture = { where: [] as Array<{ clause: string; params?: unknown }> }
    const c = controller(
      buildDs({
        org: practiceOrg({ ehrPracticeId: 'p' }),
        open: [],
        consumed: [],
        capture,
      }),
    )
    const res = makeRes()
    await c.listInboundFiles(makeReq({}), res, next)
    expect(capture.where.length).toBeGreaterThan(0)
    expect(capture.where).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          clause: expect.stringContaining('suno_practice_id'),
          params: expect.objectContaining({ practiceId: 'p' }),
        }),
      ]),
    )
    expect(
      capture.where.some(
        (call) =>
          call.params != null &&
          typeof call.params === 'object' &&
          'practiceId' in call.params &&
          call.params.practiceId !== 'p',
      ),
    ).toBe(false)
  })

  it('serializes upcoming, consumed, gap, and drop_not_ok without splitS3Key', async () => {
    const c = controller(
      buildDs({
        open: [
          fileRow({ slug: 'fileappt00123456789012', kind: 'appointment' }),
          fileRow({ slug: 'filepat001234567890123', kind: 'patient' }),
          fileRow({
            slug: 'filesaleblocked12345678',
            kind: 'sale',
            dropStatus: 'failed',
            failureReason: 'count_mismatch',
          }),
          fileRow({ slug: 'filegap001234567890123', kind: 'refund', importStatus: 'gap' }),
        ],
        consumed: [
          fileRow({
            slug: 'fileha0012345678901234',
            kind: 'hearing_aid',
            importStatus: 'consumed',
          }),
        ],
      }),
    )
    const res = makeRes()
    await c.listInboundFiles(makeReq({}), res, next)
    const payload = (res.json as ReturnType<typeof vi.fn>).mock.calls[0]![0] as {
      files: Array<Record<string, unknown>>
    }
    expect(payload.files.find((f) => f.kind === 'appointment')?.wait).toBe('parent_not_consumed')
    expect(payload.files.find((f) => f.slug === 'filesaleblocked12345678')?.wait).toBe('drop_not_ok')
    expect(payload.files.find((f) => f.slug === 'filegap001234567890123')?.importStatus).toBe('gap')
    expect(payload.files.find((f) => f.kind === 'hearing_aid')?.importStatus).toBe('consumed')
    expect(JSON.stringify(payload)).not.toMatch(/splitS3Key|Jane|Doe/)
  })
})
