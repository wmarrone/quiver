import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ORG_TYPE_BY_KEY, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import type * as SunoAdapterModule from '../../cdr/adapters/suno'
import { createOrgEhrConnectionController } from '../../controllers/orgEhrConnectionController'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import { OrgIngestBusyError } from '../../services/cdr/ingestRunRegistry'
import type { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import type { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import { testPrincipal } from '../testPrincipal'

const runHarvest = vi.fn()
const runClinicalMeasuresBackfill = vi.fn()

vi.mock('../../services/cdr/CdrHarvestService', () => ({
  CdrHarvestService: class {
    runHarvest = (...args: unknown[]) => runHarvest(...args)
    runAppointmentBackfill = vi.fn()
    runClinicalMeasuresHarvest = vi.fn()
    runClinicalMeasuresBackfill = (...args: unknown[]) => runClinicalMeasuresBackfill(...args)
  },
}))

vi.mock('../../cdr/adapters/suno', async (importOriginal) => {
  const actual = await importOriginal<typeof SunoAdapterModule>()
  return {
    ...actual,
    SunoClient: class {
      async probeConnection() {
        return {
          practice: { id: 'p', name: 'Acme' },
          probes: {
            clinic: { ok: true },
            staff: { ok: true },
            patient: { ok: true },
          },
        }
      }
    },
  }
})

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

function makeReq(opts: {
  slug?: string
  body?: unknown
  audit?: { log: ReturnType<typeof vi.fn> }
}): Request {
  return {
    params: { slug: opts.slug ?? 'acme' },
    body: opts.body ?? {},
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

function baseConnection(overrides: Partial<OrgEhrConnection> = {}): OrgEhrConnection {
  return Object.assign(new OrgEhrConnection(), {
    id: 9,
    slug: 'conn1',
    orgId: 2,
    bearerTokenCiphertext: 'v1:x',
    bearerTokenPreview: 'abcd…wxyz',
    bearerTokenRotatedAt: new Date('2026-08-01T00:00:00.000Z'),
    lastTestAt: new Date('2026-08-20T00:00:00.000Z'),
    lastTestStatus: 'success',
    lastTestError: null,
    lastSyncAt: null,
    lastSyncRunId: null,
    lastSyncStatus: null,
    harvestState: null,
    autoSyncEnabled: false,
    autoSyncIntervalMinutes: null,
    lastScheduledSuccessAt: null,
    lastScheduledFinishedAt: null,
    scheduledFailureStreak: 0,
    autoSyncPausedAt: null,
    autoSyncPauseReason: null,
    pendingFullResyncAt: null,
    ...overrides,
  })
}

function practiceOrg() {
  return {
    id: 2,
    slug: 'acme',
    type: audPracticeType,
    ehrSystem: 1,
    ehrPracticeId: 'p',
  }
}

function buildDs(opts: {
  connection: OrgEhrConnection | null
  save?: ReturnType<typeof vi.fn>
  update?: ReturnType<typeof vi.fn>
}): DataSource {
  const save = opts.save ?? vi.fn(async (row: OrgEhrConnection) => row)
  const update = opts.update ?? vi.fn(async () => ({ affected: 1 }))
  return {
    getRepository: (entity: unknown) => {
      if (entity === Org) {
        return { findOne: vi.fn().mockResolvedValue(practiceOrg()) }
      }
      if (entity === OrgEhrConnection) {
        return {
          findOne: vi.fn().mockResolvedValue(opts.connection),
          create: (row: object) => Object.assign(new OrgEhrConnection(), row),
          save,
          update,
        }
      }
      if (entity === CdrIngestionRun) {
        return { findOne: vi.fn().mockResolvedValue(null), count: vi.fn().mockResolvedValue(0) }
      }
      throw new Error(`unexpected ${String(entity)}`)
    },
  } as unknown as DataSource
}

describe('orgEhrConnectionController auto-sync + busy mutex', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('rejects enable when last test is unbound (practice id not set on the org)', async () => {
    const connection = baseConnection({ lastTestStatus: 'unbound' })
    const save = vi.fn()
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection, save }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.patchAutoSync(makeReq({ body: { enabled: true } }), res, next)
    expect(res.status).toHaveBeenCalledWith(400)
    expect(save).not.toHaveBeenCalled()
  })

  it('rejects enable without a successful Test connection', async () => {
    const connection = baseConnection({ lastTestStatus: 'failed' })
    const save = vi.fn()
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection, save }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.patchAutoSync(makeReq({ body: { enabled: true } }), res, next)
    expect(res.status).toHaveBeenCalledWith(400)
    expect(save).not.toHaveBeenCalled()
  })

  it('allows an interval edit on an already-enabled connection whose token was rotated', async () => {
    // Rotation cleared last_test_*; the job skips this org until re-test, but the
    // operator must still be able to change the cadence.
    const connection = baseConnection({ autoSyncEnabled: true, lastTestStatus: null })
    const save = vi.fn(async (row: OrgEhrConnection) => row)
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection, save }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.patchAutoSync(makeReq({ body: { enabled: true, intervalMinutes: 60 } }), res, next)
    expect(res.status).not.toHaveBeenCalledWith(400)
    expect(connection.autoSyncIntervalMinutes).toBe(60)
    expect(save).toHaveBeenCalled()
  })

  it('an interval edit does not clear a consecutive-failure pause', async () => {
    const pausedAt = new Date('2026-08-22T00:00:00.000Z')
    const connection = baseConnection({
      autoSyncEnabled: true,
      autoSyncPausedAt: pausedAt,
      autoSyncPauseReason: 'consecutive_failures',
      scheduledFailureStreak: 3,
    })
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    await c.patchAutoSync(
      makeReq({ body: { enabled: true, intervalMinutes: 90 } }),
      makeRes(),
      next,
    )
    expect(connection.autoSyncIntervalMinutes).toBe(90)
    expect(connection.autoSyncPausedAt).toEqual(pausedAt)
    expect(connection.scheduledFailureStreak).toBe(3)
  })

  it('enabling after pause clears streak and pause', async () => {
    const connection = baseConnection({
      autoSyncPausedAt: new Date('2026-08-22T00:00:00.000Z'),
      autoSyncPauseReason: 'consecutive_failures',
      scheduledFailureStreak: 3,
      lastTestStatus: 'success',
    })
    const save = vi.fn(async (row: OrgEhrConnection) => row)
    const audit = { log: vi.fn().mockResolvedValue(undefined) }
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection, save }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.patchAutoSync(makeReq({ body: { enabled: true }, audit }), res, next)
    expect(connection.autoSyncPausedAt).toBeNull()
    expect(connection.scheduledFailureStreak).toBe(0)
    expect(save).toHaveBeenCalled()
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ orgSlug: 'acme' }),
      }),
    )
  })

  it('bearer rotate clears last test so scheduled sync must re-test', async () => {
    const connection = baseConnection({
      lastTestStatus: 'success',
      lastTestAt: new Date('2026-08-20T00:00:00.000Z'),
      autoSyncEnabled: true,
    })
    const save = vi.fn(async (row: OrgEhrConnection) => row)
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection, save }),
      encryptedFields: {
        encrypt: vi.fn().mockResolvedValue('v1:cipher'),
      } as unknown as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.put(makeReq({ body: { bearerToken: 'abcdefghijklmnopqrstuvwxyz012345' } }), res, next)
    expect(connection.lastTestStatus).toBeNull()
    expect(connection.lastTestAt).toBeNull()
    expect(connection.autoSyncEnabled).toBe(true)
    expect(save).toHaveBeenCalled()
  })

  it('a successful Test connection clears a consecutive-failure pause', async () => {
    const connection = baseConnection({
      autoSyncEnabled: true,
      autoSyncPausedAt: new Date('2026-08-22T00:00:00.000Z'),
      autoSyncPauseReason: 'consecutive_failures',
      scheduledFailureStreak: 3,
    })
    const update = vi.fn(async () => ({ affected: 1 }))
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection, update }),
      encryptedFields: {
        decrypt: vi.fn().mockResolvedValue('plaintext-token'),
      } as unknown as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
        getSunoClientOptions: async () => ({
          baseUrl: 'https://suno.example',
          maxRetries: 1,
          maxRateLimitRetries: 1,
          pageDelayMs: 0,
        }),
      } as unknown as PlatformSettingsService,
    })
    await c.test(makeReq({}), makeRes(), next)
    expect(update).toHaveBeenCalledWith(
      connection.id,
      expect.objectContaining({
        lastTestStatus: 'success',
        autoSyncPausedAt: null,
        autoSyncPauseReason: null,
        scheduledFailureStreak: 0,
      }),
    )
  })

  it('a successful Test connection leaves an unpaused connection alone', async () => {
    const connection = baseConnection({ autoSyncEnabled: true })
    const update = vi.fn(async () => ({ affected: 1 }))
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection, update }),
      encryptedFields: {
        decrypt: vi.fn().mockResolvedValue('plaintext-token'),
      } as unknown as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
        getSunoClientOptions: async () => ({
          baseUrl: 'https://suno.example',
          maxRetries: 1,
          maxRateLimitRetries: 1,
          pageDelayMs: 0,
        }),
      } as unknown as PlatformSettingsService,
    })
    await c.test(makeReq({}), makeRes(), next)
    const [, patch] = update.mock.calls[0] as unknown as [number, Record<string, unknown>]
    expect(patch).not.toHaveProperty('autoSyncPausedAt')
    expect(patch).not.toHaveProperty('scheduledFailureStreak')
  })

  it('queues a full resync when auto-sync is enabled, unpaused, and last test succeeded', async () => {
    const connection = baseConnection({ autoSyncEnabled: true })
    const update = vi.fn(async () => ({ affected: 1 }))
    const audit = { log: vi.fn().mockResolvedValue(undefined) }
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection, update }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.patchPendingFullResync(makeReq({ body: { pendingFullResync: true }, audit }), res, next)
    expect(res.status).not.toHaveBeenCalledWith(400)
    expect(connection.pendingFullResyncAt).toBeInstanceOf(Date)
    expect(update).toHaveBeenCalledWith(
      connection.id,
      expect.objectContaining({ pendingFullResyncAt: connection.pendingFullResyncAt }),
    )
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'org_ehr_connection.full_resync_queued',
        resourceType: 'org_ehr_connection',
        details: expect.objectContaining({ orgSlug: 'acme' }),
      }),
    )
  })

  it('rejects queue when auto-sync is off', async () => {
    const connection = baseConnection({ autoSyncEnabled: false })
    const update = vi.fn()
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection, update }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.patchPendingFullResync(makeReq({ body: { pendingFullResync: true } }), res, next)
    expect(res.status).toHaveBeenCalledWith(400)
    expect(update).not.toHaveBeenCalled()
  })

  it('rejects queue when auto-sync is paused', async () => {
    const connection = baseConnection({
      autoSyncEnabled: true,
      autoSyncPausedAt: new Date('2026-08-22T00:00:00.000Z'),
    })
    const update = vi.fn()
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection, update }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.patchPendingFullResync(makeReq({ body: { pendingFullResync: true } }), res, next)
    expect(res.status).toHaveBeenCalledWith(400)
    expect(update).not.toHaveBeenCalled()
  })

  it('rejects queue when last test is not success', async () => {
    const connection = baseConnection({ autoSyncEnabled: true, lastTestStatus: 'failed' })
    const update = vi.fn()
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection, update }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.patchPendingFullResync(makeReq({ body: { pendingFullResync: true } }), res, next)
    expect(res.status).toHaveBeenCalledWith(400)
    expect(update).not.toHaveBeenCalled()
  })

  it('cancels a queued full resync even when auto-sync is paused', async () => {
    const connection = baseConnection({
      autoSyncEnabled: true,
      autoSyncPausedAt: new Date('2026-08-22T00:00:00.000Z'),
      pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
    })
    const update = vi.fn(async () => ({ affected: 1 }))
    const audit = { log: vi.fn().mockResolvedValue(undefined) }
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection, update }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.patchPendingFullResync(makeReq({ body: { pendingFullResync: false }, audit }), res, next)
    expect(res.status).not.toHaveBeenCalledWith(400)
    expect(connection.pendingFullResyncAt).toBeNull()
    expect(update).toHaveBeenCalledWith(connection.id, { pendingFullResyncAt: null })
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'org_ehr_connection.full_resync_cancelled',
        details: expect.objectContaining({ orgSlug: 'acme' }),
      }),
    )
  })

  it('operator sync returns 409 when org already has a running ingest', async () => {
    runHarvest.mockRejectedValue(new OrgIngestBusyError(2))
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection: baseConnection() }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.sync(makeReq({ body: { mode: 'incremental' } }), res, next)
    expect(res.status).toHaveBeenCalledWith(409)
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Ingest already running',
        status: 409,
      }),
    )
  })

  it('hydrateMetadata launches a metadata profile harvest', async () => {
    runHarvest.mockResolvedValue({ runSlug: 'hydrateslug123456789012' })
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection: baseConnection() }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.hydrateMetadata(makeReq({}), res, next)
    expect(runHarvest).toHaveBeenCalledWith(2, 1, {
      mode: 'full',
      profile: 'metadata',
      sourceRef: 'suno-metadata-hydrate',
    })
    expect(res.status).toHaveBeenCalledWith(202)
    expect(res.json).toHaveBeenCalledWith({ runSlug: 'hydrateslug123456789012' })
  })

  it('hydrateMetadata returns 409 when no connection is configured', async () => {
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection: null }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.hydrateMetadata(makeReq({}), res, next)
    expect(runHarvest).not.toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(409)
  })

  it('hydrateMetadata returns 409 when an ingest is already running', async () => {
    runHarvest.mockRejectedValue(new OrgIngestBusyError(2))
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection: baseConnection() }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.hydrateMetadata(makeReq({}), res, next)
    expect(res.status).toHaveBeenCalledWith(409)
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Ingest already running',
        status: 409,
      }),
    )
  })

  it('listRuns excludes location_merge runs', async () => {
    const find = vi.fn().mockResolvedValue([])
    const ds = {
      getRepository: (entity: unknown) => {
        if (entity === Org) {
          return { findOne: vi.fn().mockResolvedValue(practiceOrg()) }
        }
        if (entity === OrgEhrConnection) {
          return { findOne: vi.fn().mockResolvedValue(baseConnection()) }
        }
        if (entity === CdrIngestionRun) {
          return { find }
        }
        throw new Error(`unexpected ${String(entity)}`)
      },
    } as unknown as DataSource
    const c = createOrgEhrConnectionController({
      dataSource: ds,
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    const req = makeReq({})
    ;(req as { query: Record<string, string> }).query = {}
    await c.listRuns(req, res, next)
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          orgId: 2,
          importMechanism: expect.objectContaining({ _type: 'not' }),
        }),
      }),
    )
    const where = find.mock.calls[0]![0] as {
      where: { importMechanism: { _value: number } }
    }
    const { CDR_IMPORT_MECHANISM_BY_KEY } = await import('@quiver/types')
    expect(where.where.importMechanism._value).toBe(
      CDR_IMPORT_MECHANISM_BY_KEY.get('location_merge')!.code,
    )
  })

  it('listRuns copies omitted as a sibling of the still-array patientMeasurePatients', async () => {
    const { CDR_IMPORT_MECHANISM_BY_KEY } = await import('@quiver/types')
    const find = vi.fn().mockResolvedValue([
      {
        slug: 'runslug123456789012345678',
        status: 'succeeded',
        startedAt: new Date('2026-09-01T00:00:00.000Z'),
        finishedAt: new Date('2026-09-01T01:00:00.000Z'),
        recordsSeen: 0,
        recordsWritten: 0,
        recordsSkipped: 0,
        importMechanism: CDR_IMPORT_MECHANISM_BY_KEY.get('api_harvest')!.code,
        sourceRef: 'scheduled',
        errorsSummary: {
          patient_measure_patients: [
            {
              patientEhrId: '1',
              noahSessionsPatientEhrId: '1',
              sessions: 1,
              actionsSeen: 1,
              actionsProjectable: 1,
              measuresWritten: 1,
              devicesEnriched: 0,
              skipped: 0,
              decodeFailures: 0,
              status: 'ok',
            },
          ],
          truncated: true,
          omitted: 4,
        },
      },
    ])
    const ds = {
      getRepository: (entity: unknown) => {
        if (entity === Org) {
          return { findOne: vi.fn().mockResolvedValue(practiceOrg()) }
        }
        if (entity === OrgEhrConnection) {
          return { findOne: vi.fn().mockResolvedValue(baseConnection()) }
        }
        if (entity === CdrIngestionRun) {
          return { find }
        }
        throw new Error(`unexpected ${String(entity)}`)
      },
    } as unknown as DataSource
    const c = createOrgEhrConnectionController({
      dataSource: ds,
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    const req = makeReq({})
    ;(req as { query: Record<string, string> }).query = {}
    await c.listRuns(req, res, next)
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [
          expect.objectContaining({
            patientMeasurePatients: [
              expect.objectContaining({ patientEhrId: '1' }),
            ],
            patientMeasurePatientsOmitted: 4,
          }),
        ],
      }),
    )
    const payload = (res.json as ReturnType<typeof vi.fn>).mock.calls[0]![0] as {
      items: Array<{ patientMeasurePatients: unknown }>
    }
    expect(Array.isArray(payload.items[0]?.patientMeasurePatients)).toBe(true)
  })

  it('org-wide clinical measures while ungated returns 422 before harvest and never 409', async () => {
    runClinicalMeasuresBackfill.mockResolvedValue({ runSlug: 'should-not-run' })
    const c = createOrgEhrConnectionController({
      dataSource: buildDs({ connection: baseConnection({ patientCsvImportedAt: null }) }),
      encryptedFields: {} as EncryptedFieldService,
      platformSettings: {
        getAutoSyncIntervalMinutes: async () => 240,
      } as PlatformSettingsService,
    })
    const res = makeRes()
    await c.syncClinicalMeasures(makeReq({}), res, next)
    expect(res.status).toHaveBeenCalledWith(422)
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Patient CSV has not been imported',
        status: 422,
        type: '/problems/validation-failed',
      }),
    )
    expect(runClinicalMeasuresBackfill).not.toHaveBeenCalled()
  })
})
