import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrPatient } from '../../../entities/CdrPatient'
import { CdrPatientMeasure } from '../../../entities/CdrPatientMeasure'
import { CdrSourceCapture } from '../../../entities/CdrSourceCapture'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { Org } from '../../../entities/Org'
import { harvestAllNoahClinicalPatients, harvestNoahClinicalBatch } from '../noahClinicalHarvest'
import { setActiveAudgReferenceTableForTests } from '../../../cdr/audiogram/splConversion/referenceTable'
import { LostOrgIngestLeaseError } from '../orgIngestLease'

function patientLookup(find: ReturnType<typeof vi.fn>) {
  return {
    find,
    createQueryBuilder() {
      const qb = {
        where() {
          return qb
        },
        andWhere() {
          return qb
        },
        orderBy() {
          return qb
        },
        getMany: () => find(),
      }
      return qb
    },
  }
}

describe('harvestAllNoahClinicalPatients', () => {
  it('loops patient batches until the round-robin cursor wraps', async () => {
    const patientsBatch1 = [
      { id: 1, ehrId: '100' },
      { id: 2, ehrId: '200' },
    ] as CdrPatient[]
    const patientsBatch2 = [{ id: 3, ehrId: '300' }] as CdrPatient[]

    const selectBatch = vi
      .fn()
      .mockResolvedValueOnce({
        patients: patientsBatch1,
        nextState: { nextPatientId: 3, fullPassCompletedAt: null },
      })
      .mockResolvedValueOnce({
        patients: patientsBatch2,
        nextState: { nextPatientId: null, fullPassCompletedAt: '2026-05-27T12:00:00.000Z' },
      })

    const harvestBatch = vi.fn().mockResolvedValue({
      stats: [],
      decodeFailures: 0,
    })

    const counts = { seen: 0, written: 0, skipped: 0 }
    const result = await harvestAllNoahClinicalPatients({
      dataSource: {} as DataSource,
      org: { id: 1 } as Org,
      run: { id: '1', actorUserId: null } as CdrIngestionRun,
      client: {} as never,
      counts,
      actorUserId: null,
      batchSize: 2,
      selectBatch,
      harvestBatch,
    })

    expect(selectBatch).toHaveBeenCalledTimes(2)
    expect(harvestBatch).toHaveBeenCalledTimes(2)
    expect(result.patientsProcessed).toBe(3)
    expect(result.batchCount).toBe(2)
    expect(result.nextState.fullPassCompletedAt).toBe('2026-05-27T12:00:00.000Z')
  })

  it('stops the walk when onAbort throws LostOrgIngestLeaseError', async () => {
    const selectBatch = vi
      .fn()
      .mockResolvedValueOnce({
        patients: [{ id: 1, ehrId: '100' }] as CdrPatient[],
        nextState: { nextPatientId: 2, fullPassCompletedAt: null },
      })
      .mockResolvedValueOnce({
        patients: [{ id: 2, ehrId: '200' }] as CdrPatient[],
        nextState: { nextPatientId: null, fullPassCompletedAt: '2026-05-27T12:00:00.000Z' },
      })
    const harvestBatch = vi.fn().mockResolvedValue({ stats: [], decodeFailures: 0 })
    let ticks = 0
    const onAbort = () => {
      ticks++
      if (ticks > 1) throw new LostOrgIngestLeaseError(1, 'api-1')
    }

    await expect(
      harvestAllNoahClinicalPatients({
        dataSource: {} as DataSource,
        org: { id: 1 } as Org,
        run: { id: '1', actorUserId: null } as CdrIngestionRun,
        client: {} as never,
        counts: { seen: 0, written: 0, skipped: 0 },
        actorUserId: null,
        batchSize: 1,
        selectBatch,
        harvestBatch,
        onAbort,
      }),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
    expect(harvestBatch).toHaveBeenCalledTimes(1)
  })

  it('fetches has_noah_data ids first, then batches the local intersection', async () => {
    const listPatients = vi.fn(async function* (opts?: { hasNoahData?: boolean }) {
      expect(opts?.hasNoahData).toBe(true)
      yield { id: 200 }
      yield { id: 300 }
    })
    const listNoahSessionsForPatient = vi.fn(() => {
      throw new Error('sessions must not run for patients absent from the filter set')
    })
    const find = vi.fn().mockResolvedValue([
      { id: 2, ehrId: '200' },
      { id: 3, ehrId: '300' },
    ])
    const harvestBatch = vi.fn().mockResolvedValue({ stats: [], decodeFailures: 0 })

    const result = await harvestAllNoahClinicalPatients({
      dataSource: {
        getRepository: (entity: unknown) => {
          if (entity === CdrPatient) return patientLookup(find)
          return { find: vi.fn() }
        },
      } as unknown as DataSource,
      org: { id: 1 } as Org,
      run: { id: '1', actorUserId: null } as CdrIngestionRun,
      client: { listPatients, listNoahSessionsForPatient } as never,
      counts: { seen: 0, written: 0, skipped: 0 },
      actorUserId: null,
      batchSize: 50,
      harvestBatch,
    })

    expect(listPatients).toHaveBeenCalledWith({ hasNoahData: true })
    expect(harvestBatch).toHaveBeenCalledTimes(1)
    expect(harvestBatch.mock.calls[0]![0].patients.map((p: { ehrId: string }) => p.ehrId)).toEqual([
      '200',
      '300',
    ])
    expect(listNoahSessionsForPatient).not.toHaveBeenCalled()
    expect(result.patientsProcessed).toBe(2)
    expect(result.nextState.nextPatientId).toBeNull()
  })

  it('progresses when a batchSize window of local patients has zero has_noah_data matches', async () => {
    const listPatients = vi.fn(async function* () {
      yield { id: 999 }
    })
    const harvestBatch = vi.fn()
    const find = vi.fn().mockResolvedValue([])

    const result = await harvestAllNoahClinicalPatients({
      dataSource: {
        getRepository: (entity: unknown) => {
          if (entity === CdrPatient) return patientLookup(find)
          return { find: vi.fn() }
        },
      } as unknown as DataSource,
      org: { id: 1 } as Org,
      run: { id: '1', actorUserId: null } as CdrIngestionRun,
      client: { listPatients, listNoahSessionsForPatient: vi.fn() } as never,
      counts: { seen: 0, written: 0, skipped: 0 },
      actorUserId: null,
      batchSize: 50,
      harvestBatch,
    })

    expect(find).toHaveBeenCalled()
    expect(harvestBatch).not.toHaveBeenCalled()
    expect(result.patientsProcessed).toBe(0)
    expect(result.batchCount).toBe(0)
    expect(result.nextState.nextPatientId).toBeNull()
    expect(result.nextState.fullPassCompletedAt).toEqual(expect.any(String))
  })
})

describe('harvestNoahClinicalBatch', () => {
  it('does not swallow LostOrgIngestLeaseError as a per-patient failure', async () => {
    let ticks = 0
    const onAbort = () => {
      ticks++
      if (ticks > 1) throw new LostOrgIngestLeaseError(1, 'api-1')
    }

    await expect(
      harvestNoahClinicalBatch({
        dataSource: {} as DataSource,
        org: { id: 1 } as Org,
        run: { id: '1', actorUserId: null } as CdrIngestionRun,
        client: {} as never,
        patients: [
          { id: 1, ehrId: null },
          { id: 2, ehrId: '200' },
        ] as CdrPatient[],
        counts: { seen: 0, written: 0, skipped: 0 },
        actorUserId: null,
        onAbort,
      }),
    ).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
  })

  it('QVR-75-AC14: dry run and write agree when the table is unavailable', async () => {
    setActiveAudgReferenceTableForTests(null)
    const action = {
      id: 9201,
      action_id: '44444444-4444-4444-4444-444444444444',
      data_type: 1,
      action_date: '2025-01-10T10:00:00Z',
      decoded_detail_data: {
        HIMSAAudiometricStandard: {
          '@Version': '500',
          ToneThresholdAudiogram: [
            {
              EarSide: 'Left',
              AudMeasurementConditions: {
                StimulusSignalOutput: 'InsertPhoneLeft',
                StimulusdBWeighting: 'SPL',
              },
              TonePoints: [
                {
                  StimulusFrequency: '4000',
                  StimulusLevel: '70',
                  TonePointStatus: 'Normal',
                  Masked: 'false',
                },
              ],
            },
          ],
        },
      },
    }

    const initialMeasure = {
      id: 10,
      orgId: 1,
      ehrSystem: 1,
      ehrId: '44444444-4444-4444-4444-444444444444',
      noahSource: 'suno_api',
      visitId: null,
      deviceId: null,
      observedAt: new Date('2025-01-10T10:00:00Z'),
      ehrCreatedAt: null,
      ehrUpdatedAt: null,
      sourceCaptureId: 'cap-1',
      deactivatedAt: null,
      ehrSessionId: '1',
      classCode: 'DIAG',
      typeCode: 'AUDG',
      dataSchemaVersion: 1,
      data: {
        noahStandardVersion: '500',
        projectionSource: 'himsa',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            transducer: 'insert',
            conditions: {
              StimulusSignalOutput: 'InsertPhoneLeft',
              StimulusdBWeighting: 'SPL',
            },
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

    function makeHarness() {
      const storedRow = structuredClone(initialMeasure)
      const repoFor = (entity: unknown) => {
        if (entity === CdrPatientMeasure) {
          return {
            findOne: async () => storedRow,
            update: async (_where: unknown, patch: { data?: typeof storedRow.data }) => {
              if (patch.data != null) storedRow.data = patch.data
            },
            create: (r: unknown) => r,
            save: async (r: unknown) => r,
          }
        }
        if (entity === CdrSourceCapture) {
          return {
            findOne: async () => ({
              id: 'cap-1',
              raw_payload: {},
              superseded_at: null,
              seen_count: 1,
            }),
            save: async (r: unknown) => r,
            update: async () => ({ affected: 1 }),
          }
        }
        return {
          find: async () => [],
          findOne: async () => null,
        }
      }
      const ds = {
        getRepository: repoFor,
        transaction: async (
          fn: (m: {
            getRepository: typeof repoFor
            query: () => Promise<unknown>
          }) => Promise<unknown>,
        ) => fn({ getRepository: repoFor, query: async () => ({ affected: 1, insertId: 1 }) }),
      } as unknown as DataSource

      async function* listNoahSessionsForPatient() {
        yield { session_id: 1, session_date: '2025-01-10', noah_actions: [action] }
      }

      return {
        ds,
        storedRow,
        client: { listNoahSessionsForPatient, getPatient: async () => ({}) } as never,
      }
    }

    const dry = makeHarness()
    const dryOut = await harvestNoahClinicalBatch({
      dataSource: dry.ds,
      org: { id: 1, ehrSystem: 1 } as Org,
      run: { id: '1', actorUserId: null } as CdrIngestionRun,
      client: dry.client,
      patients: [{ id: 5, orgId: 1, ehrId: '200', ehrSystem: 1 } as CdrPatient],
      counts: { seen: 0, written: 0, skipped: 0 },
      actorUserId: null,
      dryRun: true,
      skipUnchangedAudg: true,
    })

    const write = makeHarness()
    const writeOut = await harvestNoahClinicalBatch({
      dataSource: write.ds,
      org: { id: 1, ehrSystem: 1 } as Org,
      run: { id: '1', actorUserId: null } as CdrIngestionRun,
      client: write.client,
      patients: [{ id: 5, orgId: 1, ehrId: '200', ehrSystem: 1 } as CdrPatient],
      counts: { seen: 0, written: 0, skipped: 0 },
      actorUserId: null,
      dryRun: false,
      skipUnchangedAudg: true,
    })

    expect(dryOut.audg).toEqual(writeOut.audg)
    expect(dryOut.audg.audg_conversion_held).toBe(1)
    expect(dryOut.audg.projectionCount).toBe(0)
    expect(write.storedRow.data).toEqual(dry.storedRow.data)
    expect(write.storedRow.data.ears[0]?.tonePoints[0]?.hearingLevelDbConverted).toBe(26)
  })
})
