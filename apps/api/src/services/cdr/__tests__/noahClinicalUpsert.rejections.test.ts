import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityManager } from 'typeorm'
import type { NoahClinicalAction } from '../../../cdr/adapters/suno/noahClinicalAction'
import type * as PatientMeasureProjections from '../../../cdr/adapters/suno/sunoPatientMeasureProjections'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { CdrPatient } from '../../../entities/CdrPatient'
import type { Org } from '../../../entities/Org'
import type { UpsertCaptureInput } from '../CdrCaptureUpsert'

type StoredRow = {
  id: string
  slug: string
  input: UpsertCaptureInput
  supersededAt: Date | null
}

const world = vi.hoisted(() => ({
  rows: [] as StoredRow[],
  calls: [] as UpsertCaptureInput[],
  supersedeCalls: [] as unknown[][],
}))

const { buildMeasureCaptureFromClinicalAction } = vi.hoisted(() => ({
  buildMeasureCaptureFromClinicalAction: vi.fn(),
}))

function sameKey(a: UpsertCaptureInput, b: UpsertCaptureInput): boolean {
  return (
    a.orgId === b.orgId &&
    a.ehrSystem === b.ehrSystem &&
    a.ehrRecordKind === b.ehrRecordKind &&
    a.ehrRecordId === b.ehrRecordId &&
    a.hashVersion === b.hashVersion &&
    a.payloadHash === b.payloadHash
  )
}

vi.mock('../CdrCaptureUpsert', () => ({
  upsertCdrSourceCapture: async (_manager: unknown, input: UpsertCaptureInput) => {
    world.calls.push(input)
    const found = world.rows.find((row) => sameKey(row.input, input))
    if (found != null) {
      if (input.restoreCurrentPayload) {
        found.supersededAt = null
        found.input = input
      }
      return { captureId: found.id, wasNew: false, slug: found.slug }
    }
    const row: StoredRow = {
      id: String(world.rows.length + 1),
      slug: `slug${world.rows.length + 1}`,
      input,
      supersededAt: null,
    }
    world.rows.push(row)
    return { captureId: row.id, wasNew: true, slug: row.slug }
  },
}))

vi.mock('../../../cdr/adapters/suno/sunoPatientMeasureProjections', async (importOriginal) => {
  const actual = await importOriginal<typeof PatientMeasureProjections>()
  return { ...actual, buildMeasureCaptureFromClinicalAction }
})

import {
  emptyNoahClinicalUpsertCounters,
  NOAH_CLINICAL_SCOPE_FULL,
  upsertNoahClinicalAction,
} from '../noahClinicalUpsert'
import { unprojectedStubHash } from '../noahUnprojectedRejection'

const ACTION_ID = '11111111-1111-1111-1111-111111111111'
const observedAt = new Date('2024-12-20T21:16:01.000Z')

function rejection(reason: 'base64_over_cap' | 'decode_timeout', sha: string, byteSize = 100) {
  return { status: 'parse_rejected' as const, reason, byteSize, payloadSha256: sha.repeat(64) }
}

function clinical(rejections: ReturnType<typeof rejection>[]): NoahClinicalAction {
  return {
    source: 'suno_api',
    canonicalEhrId: ACTION_ID,
    dataType: 1,
    typeOfData: 'Audiogram',
    actionDescription: 'Pure tone audiometry',
    actionDate: observedAt,
    sessionDate: '2024-12-20',
    noahPatientGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    sunoRowId: '1',
    actionId: ACTION_ID,
    normalized: null,
    sourceUsed: 'decoded_detail_data',
    rejections,
    captureFields: {
      id: 1,
      action_id: ACTION_ID,
      action_date: '2024-12-20T21:16:01.000Z',
      data_type: 1,
      data_type_display: 'Audiogram',
      session_id: 9,
      patient_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    },
  } as unknown as NoahClinicalAction
}

function projected() {
  return {
    partial: {
      ehrId: ACTION_ID,
      classCode: 'DIAG',
      typeCode: 'AUDG',
      data: { ears: [] },
      dataSchemaVersion: 1,
      observedAt,
    },
    capture: {
      id: 1,
      action_id: ACTION_ID,
      action_date: '2024-12-20T21:16:01.000Z',
      action_description: 'Pure tone audiometry',
      data_type: 1,
      data_type_display: 'Audiogram',
      _session: {
        session_id: 9,
        session_date: '2024-12-20',
        patient_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      },
      normalized: { ToneThresholdAudiogram: {} },
      sourceUsed: 'decoded_detail_data',
    },
    observedAt,
    earSide: 'left' as const,
  }
}

function manager(): EntityManager {
  const measures = {
    findOne: async () => null,
    update: async () => undefined,
    save: async (row: Record<string, unknown>) => ({ id: '2', ...row }),
    create: (row: Record<string, unknown>) => ({ id: '2', ...row }),
  }
  const captures = {
    findOne: async ({ where }: { where: Partial<UpsertCaptureInput> }) => {
      const row = world.rows.find(
        (item) =>
          item.input.ehrRecordId === where.ehrRecordId &&
          item.input.hashVersion === where.hashVersion &&
          item.input.payloadHash === where.payloadHash,
      )
      return row == null ? null : { id: row.id, supersededAt: row.supersededAt }
    },
  }
  return {
    getRepository: (entity: { name?: string }) =>
      entity?.name === 'CdrSourceCapture' ? captures : measures,
    query: async (sql: string, params: unknown[]) => {
      world.supersedeCalls.push(params)
      if (!sql.includes('UPDATE cdr_source_capture')) return []
      for (const row of world.rows) {
        const isStub =
          row.input.rawPayload != null && 'canonicalEhrId' in (row.input.rawPayload as object)
        if (isStub && row.input.ehrRecordId === params[2] && row.supersededAt == null) {
          row.supersededAt = new Date()
          row.input = { ...row.input, rawPayload: null, parseRejections: null }
        }
      }
      return []
    },
  } as unknown as EntityManager
}

function dataSource(opts: { failAfter?: boolean } = {}): DataSource {
  return {
    transaction: async <T>(fn: (m: EntityManager) => Promise<T>) => {
      const result = await fn(manager())
      if (opts.failAfter) throw new Error('commit failed')
      return result
    },
  } as unknown as DataSource
}

async function upsert(
  action: NoahClinicalAction,
  counters = emptyNoahClinicalUpsertCounters(),
  source: DataSource = dataSource(),
) {
  await upsertNoahClinicalAction({
    dataSource: source,
    org: { id: 8, ehrSystem: 1 } as Org,
    run: { id: '50', actorUserId: null } as CdrIngestionRun,
    patient: { id: 486 } as CdrPatient,
    clinical: action,
    scope: NOAH_CLINICAL_SCOPE_FULL,
    visits: [],
    devicesForMeasures: [],
    counters,
  })
  return counters
}

function rejectionLogs(spy: ReturnType<typeof vi.spyOn>) {
  return spy.mock.calls.filter((call) => call[0] === '[noah-es] parse_rejected')
}

describe('Suno and KB rejection plumbing', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    world.rows.length = 0
    world.calls.length = 0
    world.supersedeCalls.length = 0
    buildMeasureCaptureFromClinicalAction.mockReset()
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('measure route', () => {
    beforeEach(() => buildMeasureCaptureFromClinicalAction.mockReturnValue(projected()))

    it('stores the reasons on the capture, counts and logs once per hash after commit', async () => {
      const counters = emptyNoahClinicalUpsertCounters()
      const action = clinical([rejection('base64_over_cap', 'a')])

      await upsert(action, counters)
      await upsert(action, counters)

      const stored = world.calls[0]?.parseRejections
      expect(stored).toEqual([
        { status: 'parse_rejected', reason: 'base64_over_cap', byteSize: 100 },
      ])
      expect(counters.parseRejected.base64_over_cap).toBe(1)
      const logs = rejectionLogs(errorSpy)
      expect(logs).toHaveLength(1)
      expect(logs[0]?.[1]).toMatchObject({ reason: 'base64_over_cap', captureSlug: 'slug1' })
      expect(counters.measuresWritten).toBe(2)
    })

    it('does not count or log when the transaction fails to commit', async () => {
      const counters = emptyNoahClinicalUpsertCounters()

      await upsert(
        clinical([rejection('base64_over_cap', 'a')]),
        counters,
        dataSource({ failAfter: true }),
      )

      expect(counters.parseRejected.base64_over_cap).toBe(0)
      expect(rejectionLogs(errorSpy)).toHaveLength(0)
      expect(counters.skipped).toBe(1)
    })

    it('a clean decode leaves no stub and counts nothing', async () => {
      const counters = await upsert(clinical([]))

      expect(counters.parseRejected.base64_over_cap).toBe(0)
      expect(rejectionLogs(errorSpy)).toHaveLength(0)
      expect(counters.measuresWritten).toBe(1)
      expect(world.rows.every((row) => (row.input.parseRejections ?? []).length === 0)).toBe(true)
    })
  })

  describe('unprojected route', () => {
    beforeEach(() => buildMeasureCaptureFromClinicalAction.mockReturnValue(null))

    it('writes a metadata-only stub, counts once, and skips the action', async () => {
      const counters = emptyNoahClinicalUpsertCounters()
      const action = clinical([rejection('base64_over_cap', 'a')])

      await upsert(action, counters)
      await upsert(action, counters)

      expect(world.rows).toHaveLength(1)
      expect(world.rows[0]?.input.rawPayload).toEqual({
        canonicalEhrId: ACTION_ID,
        source: 'suno_api',
        sourceUsed: 'decoded_detail_data',
      })
      expect(world.rows[0]?.input.ehrRecordKind).toBe('patient_measure')
      expect(counters.parseRejected.base64_over_cap).toBe(1)
      expect(rejectionLogs(errorSpy)).toHaveLength(1)
      expect(counters.skipped).toBe(2)
      expect(counters.measuresWritten).toBe(0)
    })

    it('a later, different rejection on the same record is a second stub that logs once', async () => {
      const counters = emptyNoahClinicalUpsertCounters()

      await upsert(clinical([rejection('decode_timeout', 'a')]), counters)
      await upsert(clinical([rejection('base64_over_cap', 'b')]), counters)
      await upsert(clinical([rejection('base64_over_cap', 'b')]), counters)

      expect(world.rows).toHaveLength(2)
      expect(world.rows[0]?.input.payloadHash).not.toBe(world.rows[1]?.input.payloadHash)
      expect(counters.parseRejected.decode_timeout).toBe(1)
      expect(counters.parseRejected.base64_over_cap).toBe(1)
      expect(rejectionLogs(errorSpy)).toHaveLength(2)
    })

    it('keys the stub on the rejected payload hash, not on the action alone', () => {
      const action = clinical([])
      const one = unprojectedStubHash(action, [rejection('base64_over_cap', 'a')])
      const same = unprojectedStubHash(action, [rejection('base64_over_cap', 'a')])
      const other = unprojectedStubHash(action, [rejection('base64_over_cap', 'b')])
      expect(one).toBe(same)
      expect(one).not.toBe(other)
    })

    it('supersedes the stub when a later harvest of the record decodes cleanly', async () => {
      const counters = emptyNoahClinicalUpsertCounters()
      const rejected = clinical([rejection('base64_over_cap', 'a')])
      await upsert(rejected, counters)
      expect(world.rows[0]?.supersededAt).toBeNull()

      buildMeasureCaptureFromClinicalAction.mockReturnValue(projected())
      await upsert(clinical([]), counters)

      expect(world.rows[0]?.supersededAt).not.toBeNull()
      expect(world.rows[0]?.input.parseRejections).toBeNull()
      expect(world.supersedeCalls.at(-1)).toEqual([8, 1, ACTION_ID])
    })

    it('does not supersede on a harvest that still carries a rejection', async () => {
      const counters = emptyNoahClinicalUpsertCounters()
      await upsert(clinical([rejection('base64_over_cap', 'a')]), counters)

      buildMeasureCaptureFromClinicalAction.mockReturnValue(projected())
      await upsert(clinical([rejection('decode_timeout', 'c')]), counters)

      expect(world.rows[0]?.supersededAt).toBeNull()
    })

    it('logs again when the same rejection returns after its stub was superseded', async () => {
      const counters = emptyNoahClinicalUpsertCounters()
      const rejected = clinical([rejection('base64_over_cap', 'a')])
      await upsert(rejected, counters)
      buildMeasureCaptureFromClinicalAction.mockReturnValue(projected())
      await upsert(clinical([]), counters)
      buildMeasureCaptureFromClinicalAction.mockReturnValue(null)

      await upsert(rejected, counters)

      expect(counters.parseRejected.base64_over_cap).toBe(2)
      expect(rejectionLogs(errorSpy)).toHaveLength(2)
      const stubs = world.rows.filter((row) => row.input.hashVersion === 2)
      expect(stubs).toHaveLength(1)
      expect(stubs[0]?.supersededAt).toBeNull()
      expect(stubs[0]?.input.parseRejections).toHaveLength(1)
    })

    it('adds up per-hash counts across actions for the run summary', async () => {
      const counters = emptyNoahClinicalUpsertCounters()
      const other = {
        ...clinical([rejection('base64_over_cap', 'b')]),
        canonicalEhrId: 'second-action',
      }

      await upsert(clinical([rejection('base64_over_cap', 'a')]), counters)
      await upsert(other as NoahClinicalAction, counters)
      await upsert(clinical([rejection('decode_timeout', 'c')]), counters)

      expect(counters.parseRejected.base64_over_cap).toBe(2)
      expect(counters.parseRejected.decode_timeout).toBe(1)
    })
  })
})
