import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityTarget } from 'typeorm'
import { extractAsiMeasurements } from '../../../services/arrowSpeechIndex/asiMeasureExtract'
import { extractBullseyeMeasurements } from '../../../services/bullseye/bullseyeMeasureExtract'
import { CdrPatientMeasure } from '../../../entities/CdrPatientMeasure'
import { CdrSourceCapture } from '../../../entities/CdrSourceCapture'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { CdrPatient } from '../../../entities/CdrPatient'
import type { Org } from '../../../entities/Org'
import { CdrOrgIngestLease } from '../../../entities/CdrOrgIngestLease'
import { harvestNoahClinicalBatch } from '../noahClinicalHarvest'
import { releaseOrgIngestLease } from '../orgIngestLease'
import {
  assertClinicalMeasuresBackfillStart,
  clinicalMeasuresProjectionCountName,
  resolveClinicalMeasuresBackfillOptions,
} from '../CdrHarvestService'
import { audgDataBytesEqual, stableJson } from '../audgBackfillAccounting'
import {
  parseClinicalMeasuresBackfillArgs,
  requireActiveOperator,
} from '../../../jobs/clinical-measures-backfill/args'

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

function himsaAction(stimulus: string | null) {
  const conditions =
    stimulus == null
      ? {}
      : {
          StimulusSignalOutput: stimulus,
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
            AudMeasurementConditions: conditions,
            TonePoints: [
              {
                StimulusFrequency: '1000',
                StimulusLevel: '40',
                TonePointStatus: 'Normal',
                Masked: 'false',
              },
            ],
          },
        ],
      },
    },
  }
}

function sessionFor(action: unknown) {
  return { noah_actions: [action] }
}

type WriteLog = string[]

function dataSourceFor(params: {
  measure: { data: unknown; id: number; noahSource?: string }
  capture: { raw_payload: unknown; superseded_at: null; seen_count: number }
  writes: WriteLog
  leases: Array<{ orgId: number; holder: string }>
}): DataSource {
  const measureRepo = {
    findOne: async () => params.measure,
    update: async (_where: unknown, patch: { data?: unknown }) => {
      params.writes.push('measure.update')
      if (patch.data != null) params.measure.data = patch.data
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

async function runBatch(ds: DataSource, stimulus: string | null, dryRun: boolean) {
  async function* listNoahSessionsForPatient() {
    yield sessionFor(himsaAction(stimulus))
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
  })
}

describe('clinical measures backfill', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('dry run leaves captures, harvest state, and measures unchanged', async () => {
    const measure = {
      id: 3,
      data: structuredClone(STORED_OTHER),
    }
    const capture = {
      raw_payload: { vendor: 'not-the-live-air-conductor-payload' },
      superseded_at: null,
      seen_count: 2,
    }
    const harvestState = { cursor: 'stay-put' }
    const connection = { harvestState, lastSyncAt: '2020-01-01T00:00:00.000Z' }
    const writes: WriteLog = []
    const leases = [{ orgId: 1, holder: 'backfill-holder' }]
    const ds = dataSourceFor({ measure, capture, writes, leases })

    const result = await runBatch(ds, 'AirConductorLeft', true)

    expect(writes.filter((w) => w !== 'lease.delete')).toEqual([])
    expect(capture.raw_payload).toEqual({ vendor: 'not-the-live-air-conductor-payload' })
    expect(capture.superseded_at).toBeNull()
    expect(capture.seen_count).toBe(2)
    expect(connection.harvestState).toEqual({ cursor: 'stay-put' })
    expect(connection.lastSyncAt).toBe('2020-01-01T00:00:00.000Z')
    expect(audgDataBytesEqual(measure.data, STORED_OTHER)).toBe(true)
    expect(result.audg.projectionCount).toBe(1)
    expect(result.audg.audg_stimulus_undetermined).toBe(0)

    const summary = {
      [clinicalMeasuresProjectionCountName(true)]: result.audg.projectionCount,
      audg_stimulus_undetermined: result.audg.audg_stimulus_undetermined,
    }
    expect(summary).toEqual({
      audg_projection_would_change: 1,
      audg_stimulus_undetermined: 0,
    })
    expect(JSON.stringify(summary)).not.toContain('patient-slug-secret')

    await releaseOrgIngestLease(ds, 1, 'backfill-holder')
    expect(leases).toEqual([])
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

    const result = await runBatch(ds, 'AirConductorLeft', false)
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
    const again = await runBatch(ds, 'AirConductorLeft', false)
    expect(again.audg.projectionCount).toBe(0)
    expect(stableJson(measure.data)).toBe(firstBytes)
    expect(writes.filter((w) => w === 'measure.update')).toHaveLength(1)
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

  it('refuses a prod dry run without SHA, operator, or a writing run without the go link', () => {
    vi.stubEnv('QUIVER_ENV', 'prod')
    expect(() =>
      assertClinicalMeasuresBackfillStart(
        resolveClinicalMeasuresBackfillOptions({ dryRun: true, operatorSlug: 'op' }),
      ),
    ).toThrow(/commit SHA/)
    expect(() =>
      assertClinicalMeasuresBackfillStart(
        resolveClinicalMeasuresBackfillOptions({
          dryRun: true,
          commitSha: 'abc',
          operatorSlug: 'op',
        }),
      ),
    ).not.toThrow()
    expect(() =>
      assertClinicalMeasuresBackfillStart(
        resolveClinicalMeasuresBackfillOptions({
          dryRun: false,
          commitSha: 'abc',
          operatorSlug: 'op',
        }),
      ),
    ).toThrow(/Mark/)
  })

  it('checks the operator against an active user before a run row exists', async () => {
    const args = parseClinicalMeasuresBackfillArgs(['--org', 'clinic-slug'], {
      CLINICAL_MEASURES_BACKFILL_DRY_RUN: 'true',
      CLINICAL_MEASURES_BACKFILL_OPERATOR: 'operator-slug',
      QUIVER_COMMIT_SHA: 'abc123',
    })
    expect(args).toMatchObject({
      orgSlug: 'clinic-slug',
      dryRun: true,
      operatorSlug: 'operator-slug',
      commitSha: 'abc123',
    })
    await expect(requireActiveOperator(async () => null, args.operatorSlug)).rejects.toThrow(
      /active user/,
    )
    const user = await requireActiveOperator(
      async () => ({ id: 9, slug: 'operator-slug' }),
      args.operatorSlug,
    )
    expect(user.id).toBe(9)
  })
})
