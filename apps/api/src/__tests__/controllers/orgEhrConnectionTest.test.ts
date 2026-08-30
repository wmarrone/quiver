import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ORG_TYPE_BY_KEY, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import type * as SunoAdapterModule from '../../cdr/adapters/suno'
import { createOrgEhrConnectionController } from '../../controllers/orgEhrConnectionController'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import {
  DECRYPT_TEST_ERROR,
  formatUnboundLastTestError,
} from '../../services/cdr/ehrConnectionTest'
import { FieldDecryptFailedError } from '../../services/crypto/EncryptedFieldService'
import type { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import type { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import { testPrincipal } from '../testPrincipal'

const probeConnection = vi.fn()

vi.mock('../../services/cdr/CdrHarvestService', () => ({
  CdrHarvestService: class {},
}))
vi.mock('../../services/cdr/CdrBillingCsvImportService', () => ({
  CdrBillingCsvImportService: class {},
}))
vi.mock('../../services/cdr/CdrPaymentsCsvImportService', () => ({
  CdrPaymentsCsvImportService: class {},
}))
vi.mock('../../services/cdr/CdrNoahKbExportImportService', () => ({
  CdrNoahKbExportImportService: class {},
}))

vi.mock('../../cdr/adapters/suno', async (importOriginal) => {
  const actual = await importOriginal<typeof SunoAdapterModule>()
  return {
    ...actual,
    SunoClient: class {
      async probeConnection() {
        return probeConnection()
      }
    },
  }
})

const audPracticeType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const next = vi.fn()

const okResult = {
  practice: { id: '1333', name: 'Hub Hearing', timezone: 'us/central' },
  probes: {
    clinic: { ok: true },
    staff: { ok: true },
    patient: { ok: true },
  },
}

function makeRes(): Response {
  return {
    status: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
    type: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    end: vi.fn().mockReturnThis(),
  } as unknown as Response
}

function makeReq(): Request {
  return {
    params: { slug: 'acme' },
    body: {},
    audit: { log: vi.fn().mockResolvedValue(undefined) },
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

function connection(): OrgEhrConnection {
  return Object.assign(new OrgEhrConnection(), {
    id: 9,
    slug: 'conn1',
    orgId: 2,
    bearerTokenCiphertext: 'v1:x',
    bearerTokenPreview: 'abcd…wxyz',
    lastTestStatus: null,
    lastTestError: null,
    autoSyncPauseReason: null,
  })
}

function buildDs(opts: { ehrPracticeId: string | null; update?: ReturnType<typeof vi.fn> }) {
  const update = opts.update ?? vi.fn(async () => ({ affected: 1 }))
  const org = {
    id: 2,
    slug: 'acme',
    type: audPracticeType,
    ehrSystem: 1,
    ehrPracticeId: opts.ehrPracticeId,
  }
  const orgRepo = {
    findOne: vi.fn().mockResolvedValue(org),
    save: vi.fn(),
    update: vi.fn(),
  }
  return {
    update,
    org,
    orgRepo,
    ds: {
      getRepository: (entity: unknown) => {
        if (entity === Org) {
          return orgRepo
        }
        if (entity === OrgEhrConnection) {
          return {
            findOne: vi.fn().mockResolvedValue(connection()),
            update,
          }
        }
        if (entity === CdrIngestionRun) {
          return { findOne: vi.fn().mockResolvedValue(null), count: vi.fn().mockResolvedValue(0) }
        }
        throw new Error(`unexpected ${String(entity)}`)
      },
    } as unknown as DataSource,
  }
}

function controller(ds: DataSource, decrypt: EncryptedFieldService['decrypt']) {
  return createOrgEhrConnectionController({
    dataSource: ds,
    encryptedFields: { decrypt } as unknown as EncryptedFieldService,
    platformSettings: {
      getAutoSyncIntervalMinutes: async () => 240,
      getSunoClientOptions: async () => ({
        baseUrl: 'https://suno.example',
        maxRetries: 5,
        maxRateLimitRetries: 12,
        pageDelayMs: 1000,
      }),
    } as unknown as PlatformSettingsService,
  })
}

describe('orgEhrConnectionController.test probes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    probeConnection.mockResolvedValue(okResult)
  })

  it('returns unbound 200 and does not write ehrPracticeId when the org has none', async () => {
    const { ds, update, org, orgRepo } = buildDs({ ehrPracticeId: null })
    const res = makeRes()
    await controller(ds, vi.fn().mockResolvedValue('token')).test(makeReq(), res, next)
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'unbound',
        practice: { id: '1333', name: 'Hub Hearing', timezone: 'us/central' },
      }),
    )
    expect(res.status).not.toHaveBeenCalledWith(502)
    expect(org.ehrPracticeId).toBeNull()
    expect(orgRepo.save).not.toHaveBeenCalled()
    expect(orgRepo.update).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledWith(9, {
      lastTestAt: expect.any(Date),
      lastTestStatus: 'unbound',
      lastTestError: formatUnboundLastTestError(okResult.practice),
    })
  })

  it('stores only the unbound copy-paste line when staff or patients fail', async () => {
    probeConnection.mockResolvedValue({
      practice: { id: '1333', name: 'Hub Hearing', timezone: 'us/central' },
      probes: {
        clinic: { ok: true },
        staff: { ok: false, error: 'Suno returned 403 GET https://example.test/v1/staff/ (limit=1)' },
        patient: { ok: true },
      },
    })
    const { ds, update, org } = buildDs({ ehrPracticeId: null })
    const res = makeRes()
    await controller(ds, vi.fn().mockResolvedValue('token')).test(makeReq(), res, next)
    expect(org.ehrPracticeId).toBeNull()
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'unbound',
        probes: expect.objectContaining({ staff: { ok: false, error: expect.any(String) } }),
      }),
    )
    expect(update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({
        lastTestStatus: 'unbound',
        lastTestError: formatUnboundLastTestError(okResult.practice),
      }),
    )
    expect(update.mock.calls[0]?.[1].lastTestError).not.toMatch(/Staff:/)
  })

  it('fails 502 on practice mismatch without treating it as a Quiver 401', async () => {
    const { ds, update } = buildDs({ ehrPracticeId: '9999' })
    const res = makeRes()
    await controller(ds, vi.fn().mockResolvedValue('token')).test(makeReq(), res, next)
    expect(res.status).toHaveBeenCalledWith(502)
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        detail: expect.stringContaining('1333'),
      }),
    )
    expect(update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ lastTestStatus: 'failed' }),
    )
  })

  it('returns 200 success when the org EHR practice id matches', async () => {
    const { ds, update } = buildDs({ ehrPracticeId: '1333' })
    const res = makeRes()
    await controller(ds, vi.fn().mockResolvedValue('token')).test(makeReq(), res, next)
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }))
    expect(update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ lastTestStatus: 'success' }),
    )
  })

  it('returns 502 not 401 when Suno clinics is 403', async () => {
    probeConnection.mockResolvedValue({
      practice: null,
      probes: {
        clinic: {
          ok: false,
          error: 'Suno returned 403 GET https://prod.suno.tech/v1/clinics/ (limit=1)',
        },
        staff: { ok: true },
        patient: { ok: true },
      },
    })
    const { ds, update } = buildDs({ ehrPracticeId: '1333' })
    const res = makeRes()
    await controller(ds, vi.fn().mockResolvedValue('token')).test(makeReq(), res, next)
    expect(res.status).toHaveBeenCalledWith(502)
    expect(res.status).not.toHaveBeenCalledWith(401)
    expect(update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ lastTestStatus: 'failed' }),
    )
  })

  it('keeps lastTestStatus success when staff or patients fail', async () => {
    probeConnection.mockResolvedValue({
      practice: { id: '1333', name: 'Hub Hearing', timezone: 'us/central' },
      probes: {
        clinic: { ok: true },
        staff: { ok: false, error: 'Suno returned 403 GET https://example.test/v1/staff/ (limit=1)' },
        patient: { ok: true },
      },
    })
    const { ds, update } = buildDs({ ehrPracticeId: '1333' })
    const res = makeRes()
    await controller(ds, vi.fn().mockResolvedValue('token')).test(makeReq(), res, next)
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }))
    expect(update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({
        lastTestStatus: 'success',
        lastTestError: expect.stringContaining('Staff:'),
      }),
    )
  })

  it('persists failed last-test when the probe path throws', async () => {
    probeConnection.mockRejectedValue(new Error('settings boom'))
    const { ds, update } = buildDs({ ehrPracticeId: '1333' })
    const res = makeRes()
    await controller(ds, vi.fn().mockResolvedValue('token')).test(makeReq(), res, next)
    expect(res.status).toHaveBeenCalledWith(502)
    expect(update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ lastTestStatus: 'failed', lastTestError: 'settings boom' }),
    )
  })

  it('does not construct a Suno client when decrypt fails', async () => {
    const { ds, update } = buildDs({ ehrPracticeId: '1333' })
    const res = makeRes()
    await controller(ds, vi.fn().mockRejectedValue(new FieldDecryptFailedError())).test(
      makeReq(),
      res,
      next,
    )
    expect(probeConnection).not.toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(502)
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ detail: DECRYPT_TEST_ERROR }),
    )
    expect(update).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ lastTestError: DECRYPT_TEST_ERROR }),
    )
  })

  it('rethrows unexpected decrypt errors instead of labeling them as token decrypt', async () => {
    const { ds, update } = buildDs({ ehrPracticeId: '1333' })
    await expect(
      controller(ds, vi.fn().mockRejectedValue(new Error('kms wiring'))).test(
        makeReq(),
        makeRes(),
        next,
      ),
    ).rejects.toThrow('kms wiring')
    expect(probeConnection).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })
})
