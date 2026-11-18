import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityTarget } from 'typeorm'
import { ORG_TYPE_BY_KEY, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { extractAsiMeasurements } from '../../../services/arrowSpeechIndex/asiMeasureExtract'
import { extractBullseyeMeasurements } from '../../../services/bullseye/bullseyeMeasureExtract'
import { CdrIngestAcquireLatch } from '../../../entities/CdrIngestAcquireLatch'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrPatientDevice } from '../../../entities/CdrPatientDevice'
import { CdrPatientMeasure } from '../../../entities/CdrPatientMeasure'
import { CdrSourceCapture } from '../../../entities/CdrSourceCapture'
import { CdrVisit } from '../../../entities/CdrVisit'
import type { Org } from '../../../entities/Org'
import { Org as OrgEntity } from '../../../entities/Org'
import { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import { CdrOrgIngestLease } from '../../../entities/CdrOrgIngestLease'
import { projectAudgFromHimsa } from '../../../cdr/adapters/suno/sunoNoahHimsaProjections'
import { CdrHarvestService } from '../CdrHarvestService'
import { harvestNoahClinicalBatch } from '../noahClinicalHarvest'
import { clinicalMeasuresProjectionCountName } from '../clinicalMeasuresBackfillGate'
import {
  AUDG_COLLECTION_ONLY_CREATED_NOTE,
  audgDataBytesEqual,
  stableJson,
} from '../audgBackfillAccounting'
import { upsertMeasureRow } from '../noahClinicalUpsert'
import { setActiveAudgReferenceTableForTests } from '../../../cdr/audiogram/splConversion/referenceTable'
import { STUB_AUDG_REFERENCE_TABLE } from '../../../cdr/audiogram/splConversion/__tests__/fixtures/stubReferenceTable'
import {
  parseClinicalMeasuresBackfillArgs,
  requireActiveOperator,
} from '../../../jobs/clinical-measures-backfill/args'

const COMMIT_SHA = 'a'.repeat(40)

const MINIMAL_REMS = {
  noahStandardVersion: '500',
  earSide: 'left' as const,
  targetGains: [{ frequencyHz: 1000, levelDb: 10 }],
  signalLevelDbSpl: 65,
  targetMode: 'gain' as const,
  curves: [
    {
      kind: 'aided' as const,
      signalLevelDbSpl: 65,
      points: [{ frequencyHz: 1000, levelDb: 20, inputDb: 10, outputDb: 20 }],
    },
  ],
}

const STORED_OTHER = {
  noahStandardVersion: '500',
  projectionSource: 'himsa' as const,
  ears: [
    {
      earSide: 'left' as const,
      stimulusOutput: 'OTHER' as const,
      tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'Normal', masked: false }],
    },
  ],
}

function himsaAction(
  stimulus: string | null,
  tonePoints: Array<Record<string, unknown>> = [
    {
      StimulusFrequency: '1000',
      StimulusLevel: '40',
      TonePointStatus: 'Normal',
      Masked: 'false',
    },
  ],
  weighting?: string,
) {
  const conditions: Record<string, string> =
    stimulus == null
      ? {}
      : {
          StimulusSignalOutput: stimulus,
        }
  if (weighting !== undefined) conditions.StimulusdBWeighting = weighting
  return {
    id: 8001,
    action_id: '11111111-1111-1111-1111-111111111111',
    data_type: 1,
    action_date: '2024-12-20T20:00:00Z',
    decoded_detail_data: {
      HIMSAAudiometricStandard: {
        '@Version': '500',
        ToneThresholdAudiogram: [
          {
            EarSide: 'Left',
            AudMeasurementConditions: conditions,
            TonePoints: tonePoints,
          },
        ],
      },
    },
  }
}

/** Two ears, one SPL point and one unrecognised point, so the summary has both counts. */
function himsaSplAndUnknownAction() {
  const point = {
    StimulusFrequency: '1000',
    StimulusLevel: '40',
    TonePointStatus: 'Normal',
    Masked: 'false',
  }
  return {
    id: 8001,
    action_id: '11111111-1111-1111-1111-111111111111',
    data_type: 1,
    action_date: '2024-12-20T20:00:00Z',
    decoded_detail_data: {
      HIMSAAudiometricStandard: {
        '@Version': '500',
        ToneThresholdAudiogram: [
          {
            EarSide: 'Left',
            AudMeasurementConditions: {
              StimulusSignalOutput: 'AirConductorLeft',
              StimulusdBWeighting: 'SPL',
            },
            TonePoints: [point],
          },
          {
            EarSide: 'Right',
            AudMeasurementConditions: {
              StimulusSignalOutput: 'AirConductorRight',
              StimulusdBWeighting: 'HLX',
            },
            TonePoints: [{ ...point, StimulusFrequency: '2000', StimulusLevel: '55' }],
          },
        ],
      },
    },
  }
}

function sessionFor(action: unknown) {
  return { noah_actions: [action] }
}

function collectionOnlyAction(kind: 'weber' | 'masking' | 'both') {
  const standard: Record<string, unknown> = { '@Version': '500' }
  if (kind === 'weber' || kind === 'both') {
    standard.Weber = {
      AudMeasurementConditions: { StimulusSignalOutput: 'BoneConductorLeft' },
      TonePoints: [{ StimulusFrequency: 500, WeberValue: 'Left' }],
    }
  }
  if (kind === 'masking' || kind === 'both') {
    standard.AdditionalMasking = {
      StimulusFrequency: 2000,
      MaskingLevel: 55,
    }
  }
  return {
    id: 8001,
    action_id: '11111111-1111-1111-1111-111111111111',
    data_type: 1,
    action_date: '2024-12-20T20:00:00Z',
    decoded_detail_data: { HIMSAAudiometricStandard: standard },
  }
}

type WriteLog = string[]

function dataSourceFor(params: {
  measure: { data: unknown; id: number; noahSource?: string } | null
  capture: { raw_payload: unknown; superseded_at: null; seen_count: number }
  writes: WriteLog
  leases: Array<{ orgId: number; holder: string }>
}): DataSource {
  const measureRepo = {
    findOne: async () => params.measure,
    update: async (_where: unknown, patch: { data?: unknown }) => {
      params.writes.push('measure.update')
      if (patch.data != null && params.measure != null) params.measure.data = patch.data
    },
    save: async () => {
      params.writes.push('measure.save')
    },
    create: (row: unknown) => row,
  }
  const captureRepo = {
    findOne: async () => params.capture,
    save: async () => {
      params.writes.push('capture.save')
    },
    update: async () => {
      params.writes.push('capture.update')
    },
  }
  const dataSource = {
    getRepository(entity: EntityTarget<unknown>) {
      if (entity === CdrPatientMeasure) return measureRepo
      if (entity === CdrSourceCapture) return captureRepo
      if (entity === CdrOrgIngestLease) {
        return {
          delete: async (where: { orgId?: number; holder?: string }) => {
            const before = params.leases.length
            const next = params.leases.filter(
              (row) => row.orgId !== where.orgId || row.holder !== where.holder,
            )
            params.leases.splice(0, params.leases.length, ...next)
            params.writes.push('lease.delete')
            return { affected: before - next.length }
          },
        }
      }
      return {
        find: async () => [],
        findOne: async () => null,
        save: async () => {
          params.writes.push(`save:${String(entity)}`)
        },
        update: async () => {
          params.writes.push(`update:${String(entity)}`)
        },
      }
    },
    async transaction(work: (manager: DataSource) => Promise<unknown>) {
      const manager = {
        query: async () => ({ affected: 1, insertId: 99 }),
        getRepository: (entity: EntityTarget<unknown>) => dataSource.getRepository(entity),
      }
      return work(manager as unknown as DataSource)
    },
  }
  return dataSource as unknown as DataSource
}

const org = { id: 1, ehrSystem: 1 } as Org
const patient = { id: 7, ehrId: '100', ehrSystem: 1, slug: 'patient-slug-secret' } as CdrPatient
const run = {
  id: 'run-1',
  actorUserId: 4,
  startedAt: new Date('2026-10-16T00:00:00.000Z'),
} as CdrIngestionRun

function himsaActionWithWeber(stimulus: string) {
  const action = himsaAction(stimulus)
  const standard = action.decoded_detail_data.HIMSAAudiometricStandard as Record<string, unknown>
  standard.Weber = {
    AudMeasurementConditions: { StimulusSignalOutput: 'BoneConductorLeft' },
    TonePoints: [{ StimulusFrequency: 500, WeberValue: 'Left' }],
  }
  standard.AdditionalMasking = {
    StimulusFrequency: 2000,
    MaskingLevel: 55,
  }
  standard.SupplementaryData = 'SYNTHETIC-SUPPLEMENTARY'
  return action
}

async function runBatch(
  ds: DataSource,
  stimulus: string | null,
  dryRun: boolean,
  skipUnchangedAudg = false,
  tonePoints?: Array<Record<string, unknown>>,
  action: unknown = himsaAction(stimulus, tonePoints),
) {
  async function* listNoahSessionsForPatient() {
    yield sessionFor(action)
  }
  return harvestNoahClinicalBatch({
    dataSource: ds,
    org,
    run,
    client: {
      listNoahSessionsForPatient,
      getPatient: async () => ({}),
    } as never,
    patients: [patient],
    counts: { seen: 0, written: 0, skipped: 0 },
    actorUserId: 4,
    dryRun,
    skipUnchangedAudg,
  })
}

const audPracticeType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const durableWrites = new Set(['lease.insert', 'run.save', 'run.update', 'lease.delete'])

function backfillHarness(opts: {
  failVendor: boolean
  action?: unknown
  relationReads?: 'throw' | 'empty'
  measure?: { id: number; data: unknown; noahSource: string } | null
}) {
  const writes: string[] = []
  const leases: Array<{ orgId: number; holder: string }> = []
  const runs: Array<Record<string, unknown>> = []
  const measure =
    opts.measure === undefined
      ? {
          id: 3,
          data: structuredClone(STORED_OTHER),
          noahSource: 'suno_api',
        }
      : opts.measure
  const capture = {
    raw_payload: { vendor: 'not-the-live-air-conductor-payload' },
    superseded_at: null,
    seen_count: 2,
  }
  const connection = {
    id: 9,
    orgId: 1,
    bearerTokenCiphertext: 'cipher',
    harvestState: { cursor: 'stay-put' },
    lastSyncAt: '2020-01-01T00:00:00.000Z' as string | Date,
  }
  let connectionUpdates = 0
  const orgRow = {
    id: 1,
    slug: 'clinic-slug',
    type: audPracticeType,
    ehrSystem: 1,
    ehrPracticeId: 'p',
    deactivatedAt: null,
  }
  const localPatient = {
    id: 7,
    orgId: 1,
    ehrId: '100',
    ehrSystem: 1,
    slug: 'patient-slug-secret',
    noahPatientGuid: null,
  }

  function repo(entity: EntityTarget<unknown>) {
    if (entity === OrgEntity) {
      return {
        findOne: async () => orgRow,
        findOneBy: async () => orgRow,
        findOneByOrFail: async () => orgRow,
      }
    }
    if (entity === OrgEhrConnection) {
      return {
        findOne: async () => connection,
        findOneBy: async () => connection,
        update: async (_id: unknown, patch: Record<string, unknown>) => {
          connectionUpdates += 1
          Object.assign(connection, patch)
          writes.push('connection.update')
          return { affected: 1 }
        },
      }
    }
    if (entity === CdrIngestionRun) {
      return {
        create: (row: Record<string, unknown>) => ({ ...row }),
        save: async (row: Record<string, unknown>) => {
          row.id = 'run-1'
          row.slug = 'backfillrunslug00000001'
          runs.push(row)
          writes.push('run.save')
          return row
        },
        update: async (id: unknown, patch: Record<string, unknown>) => {
          const row = runs.find((item) => item.id === id)
          if (row != null) Object.assign(row, patch)
          writes.push('run.update')
          return { affected: 1 }
        },
        findOne: async (query?: { where?: { status?: string; id?: string } }) => {
          const status = query?.where?.status
          const id = query?.where?.id
          return (
            runs.find(
              (item) =>
                (status == null || item.status === status) && (id == null || item.id === id),
            ) ?? null
          )
        },
        findOneBy: async (where: { id?: string; status?: string }) =>
          runs.find(
            (item) =>
              (where.id == null || item.id === where.id) &&
              (where.status == null || item.status === where.status),
          ) ?? null,
      }
    }
    if (entity === CdrIngestAcquireLatch) {
      return { findOne: async () => ({ id: 1 }) }
    }
    if (entity === CdrOrgIngestLease) {
      return {
        findOne: async () => null,
        find: async () => leases,
        insert: async (row: { orgId: number; holder: string }) => {
          leases.push({ orgId: row.orgId, holder: row.holder })
          writes.push('lease.insert')
        },
        delete: async (where: { orgId?: number; holder?: string }) => {
          const before = leases.length
          const next = leases.filter(
            (row) => row.orgId !== where.orgId || row.holder !== where.holder,
          )
          leases.splice(0, leases.length, ...next)
          writes.push('lease.delete')
          return { affected: before - next.length }
        },
        update: async () => ({ affected: 1 }),
      }
    }
    if (entity === CdrPatient) {
      const qb = {
        where: () => qb,
        andWhere: () => qb,
        orderBy: () => qb,
        getMany: async () => [localPatient],
      }
      return {
        createQueryBuilder: () => qb,
        save: async () => {
          writes.push('patient.save')
        },
        update: async () => {
          writes.push('patient.update')
        },
      }
    }
    if (entity === CdrPatientMeasure) {
      return {
        findOne: async () => measure,
        update: async () => {
          writes.push('measure.update')
        },
        save: async () => {
          writes.push('measure.save')
        },
        create: (row: unknown) => row,
      }
    }
    if (entity === CdrSourceCapture) {
      return {
        findOne: async () => capture,
        save: async () => {
          writes.push('capture.save')
        },
        update: async () => {
          writes.push('capture.update')
        },
      }
    }
    if (entity === CdrVisit || entity === CdrPatientDevice) {
      return {
        find: async () => {
          writes.push(entity === CdrVisit ? 'visit.find' : 'device.find')
          if (opts.relationReads === 'empty') return []
          throw new Error('dry run loaded a visit or device')
        },
      }
    }
    return {
      find: async () => [],
      findOne: async () => null,
      save: async () => {
        writes.push('other.save')
      },
      update: async () => {
        writes.push('other.update')
      },
    }
  }

  const dataSource = {
    getRepository: repo,
    createQueryRunner() {
      writes.push('guid.stamp')
      return {
        connect: async () => undefined,
        startTransaction: async () => undefined,
        commitTransaction: async () => undefined,
        rollbackTransaction: async () => undefined,
        release: async () => undefined,
        query: async () => [],
      }
    },
    async transaction(
      work: (manager: {
        getRepository: typeof repo
        query: () => Promise<unknown>
      }) => Promise<unknown>,
    ) {
      return work({
        getRepository: repo,
        query: async () => ({ affected: 1, insertId: 99 }),
      })
    },
  }

  async function* listPatients() {
    await new Promise((resolve) => setTimeout(resolve, 30))
    if (opts.failVendor) throw new Error('vendor down')
    yield { id: '100' }
  }
  async function* listNoahSessionsForPatient() {
    yield {
      patient_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      ...sessionFor(
        opts.action ??
          himsaAction('AirConductorLeft', [
            {
              StimulusFrequency: '1000',
              StimulusLevel: '40',
              TonePointStatus: 'VendorFutureStatus',
              Masked: 'false',
            },
          ]),
      ),
    }
  }

  const service = new CdrHarvestService({
    dataSource: dataSource as unknown as DataSource,
    encryptedFields: { decrypt: async () => 'token' } as never,
    platformSettings: {} as never,
    createSunoClient: () =>
      ({
        listPatients,
        listNoahSessionsForPatient,
        getPatient: async () => ({}),
      }) as never,
  })

  return {
    service,
    writes,
    leases,
    runs,
    measure,
    capture,
    connection,
    patient: localPatient,
    connectionUpdates: () => connectionUpdates,
  }
}

describe('clinical measures backfill', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('dry run leaves captures, harvest state, and measures unchanged', async () => {
    const harness = backfillHarness({ failVendor: false })
    const { runSlug } = await harness.service.runClinicalMeasuresBackfill(1, 4, {
      dryRun: true,
      awaitCompletion: true,
      operatorSlug: 'operator-slug',
      commitSha: COMMIT_SHA,
    })

    expect(runSlug).toBe('backfillrunslug00000001')
    expect(harness.writes.filter((write) => !durableWrites.has(write))).toEqual([])
    expect(harness.connectionUpdates()).toBe(0)
    expect(harness.connection.harvestState).toEqual({ cursor: 'stay-put' })
    expect(harness.connection.lastSyncAt).toBe('2020-01-01T00:00:00.000Z')
    expect(harness.capture.raw_payload).toEqual({ vendor: 'not-the-live-air-conductor-payload' })
    expect(harness.capture.superseded_at).toBeNull()
    expect(harness.capture.seen_count).toBe(2)
    expect(harness.measure).not.toBeNull()
    expect(audgDataBytesEqual(harness.measure?.data, STORED_OTHER)).toBe(true)
    expect(harness.patient).toEqual({
      id: 7,
      orgId: 1,
      ehrId: '100',
      ehrSystem: 1,
      slug: 'patient-slug-secret',
      noahPatientGuid: null,
    })
    expect(harness.writes).not.toContain('patient.save')
    expect(harness.writes).not.toContain('patient.update')
    expect(harness.writes).not.toContain('capture.save')
    expect(harness.writes).not.toContain('capture.update')
    expect(harness.writes).not.toContain('measure.update')
    expect(harness.writes).not.toContain('measure.save')
    expect(harness.writes).not.toContain('other.save')
    expect(harness.leases).toEqual([])
    expect(harness.writes).not.toContain('measure.update')
    expect(harness.writes).not.toContain('measure.save')
    expect(harness.writes).not.toContain('capture.save')
    expect(harness.writes).not.toContain('capture.update')
    expect(harness.writes).not.toContain('other.save')
    expect(harness.writes).not.toContain('other.update')

    const stored = harness.runs[0]?.errorsSummary as {
      patient_measure_backfill?: Record<string, unknown>
    }
    const summary = stored.patient_measure_backfill
    expect(summary?.[clinicalMeasuresProjectionCountName(true)]).toBe(1)
    expect(summary?.audg_tone_status_unrecognized).toBe(1)
    expect(summary).not.toHaveProperty('audg_projection_changed')
    expect(summary?.audg_level_unit_spl).toBe(0)
    expect(summary?.audg_level_unit_unknown).toBe(0)
    expect(summary?.audg_weber_only_created).toBe(0)
    expect(summary?.audg_masking_only_created).toBe(0)
    expect(summary?.audg_weber_and_masking_only_created).toBe(0)
    expect(summary?.audg_collection_only_created_note).toBe(AUDG_COLLECTION_ONLY_CREATED_NOTE)
    expect(JSON.stringify(summary)).not.toContain('patient-slug-secret')
    expect(JSON.stringify(summary)).not.toContain('VendorFutureStatus')
  })

  it('records SPL and unknown point counts on the dry run and the write', async () => {
    const action = himsaSplAndUnknownAction()
    const dry = backfillHarness({ failVendor: false, action })
    await dry.service.runClinicalMeasuresBackfill(1, 4, {
      dryRun: true,
      awaitCompletion: true,
      operatorSlug: 'operator-slug',
      commitSha: COMMIT_SHA,
    })
    const drySummary = (
      dry.runs[0]?.errorsSummary as { patient_measure_backfill?: Record<string, unknown> }
    ).patient_measure_backfill
    expect(drySummary?.audg_level_unit_spl).toBe(1)
    expect(drySummary?.audg_level_unit_unknown).toBe(1)
    expect(drySummary).toHaveProperty('audg_projection_would_change')
    expect(dry.writes.filter((write) => !durableWrites.has(write))).toEqual([])
    expect(JSON.stringify(drySummary)).not.toContain('HLX')
    expect(JSON.stringify(drySummary)).not.toContain('patient-slug-secret')

    const write = backfillHarness({ failVendor: false, action, relationReads: 'empty' })
    await write.service.runClinicalMeasuresBackfill(1, 4, {
      dryRun: false,
      awaitCompletion: true,
      operatorSlug: 'operator-slug',
      commitSha: COMMIT_SHA,
      markGoUrl: 'https://github.com/arrow-audiology/quiver/pull/42',
    })
    const writeSummary = (
      write.runs[0]?.errorsSummary as { patient_measure_backfill?: Record<string, unknown> }
    ).patient_measure_backfill
    expect(writeSummary?.audg_level_unit_spl).toBe(1)
    expect(writeSummary?.audg_level_unit_unknown).toBe(1)
    expect(writeSummary).toHaveProperty('audg_projection_changed')
    expect(writeSummary).not.toHaveProperty('audg_projection_would_change')
    expect(JSON.stringify(writeSummary)).not.toContain('HLX')
    expect(JSON.stringify(writeSummary)).not.toContain('patient-slug-secret')
  })

  it('dry run leaves captures, harvest state, and measures unchanged', async () => {
    for (const kind of ['weber', 'masking', 'both'] as const) {
      const harness = backfillHarness({
        failVendor: false,
        action: collectionOnlyAction(kind),
        measure: null,
      })
      const before = {
        harvestState: structuredClone(harness.connection.harvestState),
        lastSyncAt: harness.connection.lastSyncAt,
        rawPayload: structuredClone(harness.capture.raw_payload),
        supersededAt: harness.capture.superseded_at,
        seenCount: harness.capture.seen_count,
        patient: structuredClone(harness.patient),
      }

      await harness.service.runClinicalMeasuresBackfill(1, 4, {
        dryRun: true,
        awaitCompletion: true,
        operatorSlug: 'operator-slug',
        commitSha: COMMIT_SHA,
      })

      expect(harness.writes.filter((write) => !durableWrites.has(write))).toEqual([])
      expect(harness.connectionUpdates()).toBe(0)
      expect(harness.connection.harvestState).toEqual(before.harvestState)
      expect(harness.connection.lastSyncAt).toBe(before.lastSyncAt)
      expect(harness.capture.raw_payload).toEqual(before.rawPayload)
      expect(harness.capture.superseded_at).toBe(before.supersededAt)
      expect(harness.capture.seen_count).toBe(before.seenCount)
      expect(harness.patient).toEqual(before.patient)
      expect(harness.measure).toBeNull()
      expect(harness.leases).toEqual([])
      expect(harness.writes).not.toContain('measure.save')
      expect(harness.writes).not.toContain('measure.update')
      expect(harness.writes).not.toContain('capture.save')
      expect(harness.writes).not.toContain('capture.update')
      expect(harness.writes).not.toContain('patient.save')
      expect(harness.writes).not.toContain('patient.update')
      expect(harness.writes).not.toContain('guid.stamp')

      const stored = harness.runs[0]?.errorsSummary as {
        patient_measure_backfill?: Record<string, unknown>
      }
      const summary = stored.patient_measure_backfill
      expect(summary?.[clinicalMeasuresProjectionCountName(true)]).toBe(1)
      expect(summary).not.toHaveProperty('audg_projection_changed')
      expect(summary?.audg_weber_only_created).toBe(kind === 'weber' ? 1 : 0)
      expect(summary?.audg_masking_only_created).toBe(kind === 'masking' ? 1 : 0)
      expect(summary?.audg_weber_and_masking_only_created).toBe(kind === 'both' ? 1 : 0)
      expect(summary?.audg_collection_only_created_note).toBe(AUDG_COLLECTION_ONLY_CREATED_NOTE)
      const summaryJson = JSON.stringify(summary)
      expect(summaryJson).not.toContain('patient-slug-secret')
      expect(summaryJson).not.toContain('BoneConductorLeft')
      expect(summaryJson).not.toContain('SYNTHETIC')
    }
  })

  it('a new Weber-only or masking-only row adds nothing to Bullseye or ASI', async () => {
    for (const kind of ['weber', 'masking', 'both'] as const) {
      const writes: WriteLog = []
      const capture = {
        raw_payload: { vendor: 'not-the-live-payload' },
        superseded_at: null,
        seen_count: 1,
      }
      const ds = dataSourceFor({ measure: null, capture, writes, leases: [] })
      const action = collectionOnlyAction(kind)
      const result = await runBatch(ds, null, true, true, undefined, action)
      expect(result.audg.projectionCount).toBe(1)
      expect(result.audg.audg_weber_only_created).toBe(kind === 'weber' ? 1 : 0)
      expect(result.audg.audg_masking_only_created).toBe(kind === 'masking' ? 1 : 0)
      expect(result.audg.audg_weber_and_masking_only_created).toBe(kind === 'both' ? 1 : 0)
      expect(writes).toEqual([])
      expect(capture.raw_payload).toEqual({ vendor: 'not-the-live-payload' })
      expect(capture.superseded_at).toBeNull()

      const projected = projectAudgFromHimsa(action.decoded_detail_data, 'unknown')
      expect(projected).not.toBeNull()
      expect(projected?.ears).toEqual([])
      const bullseye = extractBullseyeMeasurements(projected, [MINIMAL_REMS])
      const asi = extractAsiMeasurements(projected, [])
      expect(bullseye?.audiogram).toEqual({ left: {}, right: {} })
      expect(asi.audiogramPrimary).toEqual({ left: {}, right: {} })
      expect(asi.audiogramStrict).toEqual({ left: {}, right: {} })
    }
  })

  it('a failed dry run still releases the lease and does not touch the connection', async () => {
    const harness = backfillHarness({ failVendor: true })
    await expect(
      harness.service.runClinicalMeasuresBackfill(1, 4, {
        dryRun: true,
        awaitCompletion: true,
        operatorSlug: 'operator-slug',
        commitSha: COMMIT_SHA,
      }),
    ).rejects.toThrow(/failed/)
    expect(harness.leases).toEqual([])
    expect(harness.connectionUpdates()).toBe(0)
    expect(harness.connection.lastSyncAt).toBe('2020-01-01T00:00:00.000Z')
    expect(harness.runs[0]?.status).toBe('failed')
    expect(harness.writes).not.toContain('connection.update')
    expect(harness.writes).not.toContain('measure.update')
    expect(harness.writes).not.toContain('capture.save')
  })

  it('live payload re-derives a stored OTHER ear', async () => {
    const measure = {
      id: 3,
      data: structuredClone(STORED_OTHER),
      noahSource: 'suno_api',
      visitId: null,
      deviceId: null,
      observedAt: new Date('2024-12-20T20:00:00.000Z'),
      ehrCreatedAt: null,
      ehrUpdatedAt: null,
      sourceCaptureId: 'old',
      deactivatedAt: null,
    }
    const capture = {
      raw_payload: { StimulusSignalOutput: 'FROM_CAPTURE_ONLY' },
      superseded_at: null,
      seen_count: 1,
    }
    const writes: WriteLog = []
    const ds = dataSourceFor({ measure, capture, writes, leases: [] })

    const result = await runBatch(ds, 'AirConductorLeft', false, true)
    const written = measure.data as {
      ears: Array<{ stimulusOutput?: string; earSide?: string; transducer?: string }>
    }
    expect(written.ears[0]?.stimulusOutput).toBe('AC')
    expect(written.ears[0]?.earSide).toBe('left')
    expect(written.ears[0]?.transducer).toBe('headphone')
    expect(JSON.stringify(capture.raw_payload)).not.toContain('AirConductorLeft')
    expect(JSON.stringify(written)).not.toContain('FROM_CAPTURE_ONLY')
    expect(result.audg.audg_stimulus_undetermined).toBe(0)
    const bullseye = extractBullseyeMeasurements(written, [MINIMAL_REMS])
    const asi = extractAsiMeasurements(written, [])
    expect(bullseye?.audiogram.left[1000]).toBe(40)
    expect(asi.audiogramPrimary.left[1000]?.valueDb).toBe(40)

    const firstBytes = stableJson(measure.data)
    const again = await runBatch(ds, 'AirConductorLeft', false, true)
    expect(again.audg.projectionCount).toBe(0)
    expect(stableJson(measure.data)).toBe(firstBytes)
    expect(writes.filter((w) => w === 'measure.update')).toHaveLength(1)
  })

  it('second backfill leaves data byte-identical', async () => {
    const measure = {
      id: 3,
      data: structuredClone(STORED_OTHER),
      noahSource: 'suno_api',
      visitId: null,
      deviceId: null,
      observedAt: new Date('2024-12-20T20:00:00.000Z'),
      ehrCreatedAt: null,
      ehrUpdatedAt: null,
      sourceCaptureId: 'old',
      deactivatedAt: null,
    }
    const capture = {
      raw_payload: { StimulusSignalOutput: 'FROM_CAPTURE_ONLY' },
      superseded_at: null,
      seen_count: 1,
    }
    const ds = dataSourceFor({ measure, capture, writes: [], leases: [] })
    await runBatch(ds, 'AirConductorLeft', false, true)
    const firstBytes = stableJson(measure.data)
    const again = await runBatch(ds, 'AirConductorLeft', false, true)
    expect(again.audg.projectionCount).toBe(0)
    expect(stableJson(measure.data)).toBe(firstBytes)
  })

  it('counts unrecognized tone points on a dry run and a write', async () => {
    const tonePoints = [
      { StimulusFrequency: '500', StimulusLevel: '20', Masked: 'false' },
      {
        StimulusFrequency: '1000',
        StimulusLevel: '30',
        TonePointStatus: 4,
        Masked: 'false',
      },
      {
        StimulusFrequency: '2000',
        StimulusLevel: '35',
        TonePointStatus: 'VendorFutureStatus',
        Masked: 'false',
      },
      {
        StimulusFrequency: '4000',
        StimulusLevel: '40',
        TonePointStatus: 'Normal',
        Masked: 'false',
      },
      {
        StimulusFrequency: '8000',
        StimulusLevel: '45',
        TonePointStatus: 'CouldNotTest',
        Masked: 'false',
      },
    ]
    for (const dryRun of [true, false]) {
      const measure = {
        id: 3,
        data: structuredClone(STORED_OTHER),
        noahSource: 'suno_api',
        visitId: null,
        deviceId: null,
        observedAt: new Date('2024-12-20T20:00:00.000Z'),
        ehrCreatedAt: null,
        ehrUpdatedAt: null,
        sourceCaptureId: 'old',
        deactivatedAt: null,
      }
      const capture = {
        raw_payload: { StimulusSignalOutput: 'FROM_CAPTURE_ONLY' },
        superseded_at: null,
        seen_count: 1,
      }
      const ds = dataSourceFor({ measure, capture, writes: [], leases: [] })
      const result = await runBatch(ds, 'AirConductorLeft', dryRun, true, tonePoints)
      expect(result.audg.audg_tone_status_unrecognized).toBe(3)
      const summary = {
        audg_tone_status_unrecognized: result.audg.audg_tone_status_unrecognized,
      }
      expect(JSON.stringify(summary)).not.toContain('VendorFutureStatus')
      expect(JSON.stringify(summary)).not.toContain('patient-slug-secret')
    }
  })

  it('retains Weber and AdditionalMasking and a second run changes nothing', async () => {
    const measure = {
      id: 3,
      data: structuredClone(STORED_OTHER),
      noahSource: 'suno_api',
      visitId: null,
      deviceId: null,
      observedAt: new Date('2024-12-20T20:00:00.000Z'),
      ehrCreatedAt: null,
      ehrUpdatedAt: null,
      sourceCaptureId: 'old',
      deactivatedAt: null,
    }
    const capture = {
      raw_payload: { StimulusSignalOutput: 'FROM_CAPTURE_ONLY' },
      superseded_at: null,
      seen_count: 1,
    }
    const writes: WriteLog = []
    const ds = dataSourceFor({ measure, capture, writes, leases: [] })
    const action = himsaActionWithWeber('AirConductorLeft')

    const first = await runBatch(ds, 'AirConductorLeft', false, true, undefined, action)
    const written = measure.data as {
      ears: Array<{ stimulusOutput?: string }>
      weber?: { earSide?: string; points?: Array<{ lateralization?: string }> }
      additionalMasking?: Array<{ frequencyHz?: number; maskingLevelDb?: number }>
    }
    expect(first.audg.projectionCount).toBe(1)
    expect(clinicalMeasuresProjectionCountName(false)).toBe('audg_projection_changed')
    expect(written.ears[0]?.stimulusOutput).toBe('AC')
    expect(written.weber?.earSide).toBe('binaural')
    expect(written.weber?.points?.[0]?.lateralization).toBe('left')
    expect(written.additionalMasking).toEqual([{ frequencyHz: 2000, maskingLevelDb: 55 }])
    expect(JSON.stringify(written)).not.toContain('SYNTHETIC-SUPPLEMENTARY')
    expect(JSON.stringify(written)).not.toContain('FROM_CAPTURE_ONLY')
    expect(JSON.stringify(capture.raw_payload)).not.toContain('BoneConductorLeft')

    const firstBytes = stableJson(measure.data)
    const again = await runBatch(ds, 'AirConductorLeft', false, true, undefined, action)
    expect(again.audg.projectionCount).toBe(0)
    expect(stableJson(measure.data)).toBe(firstBytes)
    expect(writes.filter((entry) => entry === 'measure.update')).toHaveLength(1)
  })

  it('undetermined stimulus stays out of Bullseye and ASI', async () => {
    const measure = {
      id: 3,
      data: structuredClone(STORED_OTHER),
      noahSource: 'suno_api',
      visitId: null,
      deviceId: null,
      observedAt: new Date('2024-12-20T20:00:00.000Z'),
      ehrCreatedAt: null,
      ehrUpdatedAt: null,
      sourceCaptureId: 'old',
      deactivatedAt: null,
    }
    const capture = {
      raw_payload: { StimulusSignalOutput: 'FROM_CAPTURE_ONLY' },
      superseded_at: null,
      seen_count: 1,
    }
    const ds = dataSourceFor({ measure, capture, writes: [], leases: [] })
    const result = await runBatch(ds, null, false)
    const written = measure.data as {
      ears: Array<{ stimulusOutput?: string }>
    }
    expect(written.ears[0]?.stimulusOutput).toBeUndefined()
    expect(result.audg.audg_stimulus_undetermined).toBe(1)
    const bullseye = extractBullseyeMeasurements(written, [MINIMAL_REMS])
    const asi = extractAsiMeasurements(written, [])
    expect(bullseye?.audiogram.left[1000]).toBeUndefined()
    expect(asi.audiogramPrimary.left[1000]).toBeUndefined()
    const summary = {
      audg_stimulus_undetermined: result.audg.audg_stimulus_undetermined,
      missingStimulusBefore: result.audg.missingStimulusBefore,
      missingStimulusAfter: result.audg.missingStimulusAfter,
    }
    expect(JSON.stringify(summary)).not.toContain('patient-slug-secret')
    expect(JSON.stringify(summary)).not.toContain('FROM_CAPTURE_ONLY')
  })

  it('attaches a later visit when the audiogram bytes are unchanged outside the backfill', async () => {
    const data = structuredClone(STORED_OTHER)
    const observedAt = new Date('2024-12-20T20:00:00.000Z')
    const measure = {
      id: 3,
      data,
      noahSource: 'suno_api',
      visitId: null as number | null,
      deviceId: null,
      observedAt,
      ehrCreatedAt: null,
      ehrUpdatedAt: null,
      sourceCaptureId: 'old',
      deactivatedAt: null,
      ehrSessionId: null,
      classCode: 'AUD',
      typeCode: 'AUDG',
      dataSchemaVersion: 1,
    }
    const writes: string[] = []
    const measureRepo = {
      findOne: async () => measure,
      update: async (_where: unknown, patch: { visitId?: number | null }) => {
        writes.push('measure.update')
        if (patch.visitId !== undefined) measure.visitId = patch.visitId
      },
      create: (row: unknown) => row,
    }
    const visit = {
      id: 44,
      scheduledAt: observedAt,
      startedAt: new Date('2024-12-20T19:00:00.000Z'),
      endedAt: new Date('2024-12-20T21:00:00.000Z'),
    }
    const call = (skipUnchangedAudg: boolean) =>
      upsertMeasureRow({
        dataSource: {} as DataSource,
        manager: { getRepository: () => measureRepo } as never,
        org,
        run,
        patient,
        measureResult: {
          partial: {
            ehrId: '8001',
            classCode: 'AUD',
            typeCode: 'AUDG',
            data,
            observedAt,
            ehrCreatedAt: null,
            ehrUpdatedAt: null,
          },
          capture: { id: 1 } as never,
          observedAt,
          earSide: 'left',
        },
        visits: [visit] as never,
        devicesForMeasures: [],
        auditSource: 'harvest',
        clinicalSource: 'suno_api',
        prewrittenCapture: { captureId: 'cap-new', wasNew: true },
        skipUnchangedAudg,
      })

    await call(false)
    expect(measure.visitId).toBe(44)
    expect(writes).toEqual(['measure.update'])

    measure.visitId = null
    writes.length = 0
    await call(true)
    expect(measure.visitId).toBeNull()
    expect(writes).toEqual([])
  })

  it('checks the operator against an active platform admin before a run row exists', async () => {
    const args = parseClinicalMeasuresBackfillArgs(['--org', 'clinic-slug'], {
      CLINICAL_MEASURES_BACKFILL_DRY_RUN: 'true',
      CLINICAL_MEASURES_BACKFILL_OPERATOR: 'operator-slug',
      QUIVER_COMMIT_SHA: COMMIT_SHA,
    })
    expect(args.commitSha).toBe(COMMIT_SHA)
    await expect(requireActiveOperator(async () => null, args.operatorSlug)).rejects.toThrow(
      /active user/,
    )
    const user = await requireActiveOperator(
      async () => ({
        id: 9,
        slug: 'operator-slug',
        isAdmin: true,
        cognitoSub: 'cognito-sub',
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
      }),
      args.operatorSlug,
    )
    expect(user.id).toBe(9)
  })

  it('QVR-75-AC12: summary records edition, table id, and version and no values', async () => {
    try {
      setActiveAudgReferenceTableForTests(STUB_AUDG_REFERENCE_TABLE)
      const action = himsaAction(
        'InsertPhoneLeft',
        [
          {
            StimulusFrequency: '4000',
            StimulusLevel: '70',
            TonePointStatus: 'Normal',
            Masked: 'false',
          },
          {
            StimulusFrequency: '2000',
            StimulusLevel: '65',
            TonePointStatus: 'Normal',
            Masked: 'false',
          },
        ],
        'SPL',
      )

      const harness = backfillHarness({ failVendor: false, action, relationReads: 'empty' })
      await harness.service.runClinicalMeasuresBackfill(1, 4, {
        dryRun: false,
        awaitCompletion: true,
        operatorSlug: 'operator-slug',
        commitSha: COMMIT_SHA,
        markGoUrl: 'https://github.com/arrow-audiology/quiver/pull/127',
      })

      const summary = (
        harness.runs[0]?.errorsSummary as { patient_measure_backfill?: Record<string, unknown> }
      ).patient_measure_backfill
      expect(summary?.audgConversionReference).toEqual({
        edition: 'ansi_s3_6_2025+iso_389_7_2019',
        tableId: 'stub_not_a_standard',
        tableVersion: '0.0.0-stub',
      })
      expect(summary?.audg_spl_converted).toBe(1)
      expect(summary?.audg_spl_left_as_spl).toBe(1)
      expect(summary?.audg_conversion_held).toBe(0)
      expect(summary?.audg_conversion_downgraded).toBe(0)

      const refJson = JSON.stringify(summary?.audgConversionReference)
      expect(refJson).not.toContain('-44')
      expect(refJson).not.toContain('26')
      expect(refJson).not.toContain('70')
    } finally {
      setActiveAudgReferenceTableForTests(undefined)
    }
  })

  it('QVR-75-AC13: held conversions leave the run partial and the full-pass marker unchanged', async () => {
    setActiveAudgReferenceTableForTests(null)
    const action = himsaAction(
      'InsertPhoneLeft',
      [
        {
          StimulusFrequency: '4000',
          StimulusLevel: '70',
          TonePointStatus: 'Normal',
          Masked: 'false',
        },
      ],
      'SPL',
    )
    const storedConvertedMeasure = {
      id: 3,
      noahSource: 'suno_api',
      data: {
        noahStandardVersion: '500',
        projectionSource: 'himsa',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            transducer: 'insert',
            tonePoints: [
              {
                frequencyHz: 4000,
                levelDb: 70,
                levelUnit: 'spl',
                status: 'Normal',
                masked: false,
                hearingLevelDbConverted: 26,
                conversion: {
                  source: 'ansi_s3_6',
                  edition: 'ansi_s3_6_2025',
                  tableId: 'stub_not_a_standard',
                  tableVersion: '0.0.0-stub',
                  lookup: { frequencyHz: 4000, transducer: 'insert' },
                },
              },
            ],
          },
        ],
      },
    }

    // Dry run reports partial and writes no harvestState
    const dry = backfillHarness({
      failVendor: false,
      action,
      measure: structuredClone(storedConvertedMeasure),
    })
    dry.connection.harvestState = {
      cursor: 'stay-put',
      patientMeasures: {
        nextPatientId: null,
        fullPassCompletedAt: '2025-01-01T00:00:00.000Z',
      },
    } as never
    await dry.service.runClinicalMeasuresBackfill(1, 4, {
      dryRun: true,
      awaitCompletion: true,
      operatorSlug: 'operator-slug',
      commitSha: COMMIT_SHA,
    })
    expect(dry.runs[0]?.status).toBe('partial')
    const drySummary = (
      dry.runs[0]?.errorsSummary as { patient_measure_backfill?: Record<string, unknown> }
    ).patient_measure_backfill
    expect(drySummary?.audg_conversion_held).toBe(1)
    expect(drySummary?.audgConversionReference).toBeNull()
    expect(dry.writes).not.toContain('connection.update')

    // Writing run also marks status partial and preserves fullPassCompletedAt
    const write = backfillHarness({
      failVendor: false,
      action,
      relationReads: 'empty',
      measure: structuredClone(storedConvertedMeasure),
    })
    write.connection.harvestState = {
      cursor: 'stay-put',
      patientMeasures: {
        nextPatientId: null,
        fullPassCompletedAt: '2025-01-01T00:00:00.000Z',
      },
    } as never
    await write.service.runClinicalMeasuresBackfill(1, 4, {
      dryRun: false,
      awaitCompletion: true,
      operatorSlug: 'operator-slug',
      commitSha: COMMIT_SHA,
      markGoUrl: 'https://github.com/arrow-audiology/quiver/pull/127',
    })

    expect(write.runs[0]?.status).toBe('partial')
    const nextState = write.connection.harvestState as {
      patientMeasures?: { fullPassCompletedAt: string | null }
    }
    expect(nextState.patientMeasures?.fullPassCompletedAt).toBe('2025-01-01T00:00:00.000Z')
  })
})
