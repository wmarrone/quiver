import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityManager } from 'typeorm'
import type { NoahClinicalAction } from '../../../cdr/adapters/suno/noahClinicalAction'
import type * as FittingMeasureProjections from '../../../cdr/adapters/suno/sunoFittingMeasureProjections'
import type { SunoNoahActionSlimCapture } from '../../../cdr/adapters/suno/sunoNoahActionSlimCapture'
import type * as PatientMeasureProjections from '../../../cdr/adapters/suno/sunoPatientMeasureProjections'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { CdrPatient } from '../../../entities/CdrPatient'
import type { CdrPatientMeasure } from '../../../entities/CdrPatientMeasure'
import type { Org } from '../../../entities/Org'

const {
  upsertCdrSourceCapture,
  buildMeasureCaptureFromClinicalAction,
  buildFittingMeasureFromClinicalAction,
} = vi.hoisted(() => ({
  upsertCdrSourceCapture: vi.fn(),
  buildMeasureCaptureFromClinicalAction: vi.fn(),
  buildFittingMeasureFromClinicalAction: vi.fn(),
}))

vi.mock('../CdrCaptureUpsert', () => ({
  upsertCdrSourceCapture,
}))

vi.mock('../../../cdr/adapters/suno/sunoPatientMeasureProjections', async (importOriginal) => {
  const actual = await importOriginal<typeof PatientMeasureProjections>()
  return { ...actual, buildMeasureCaptureFromClinicalAction }
})

vi.mock('../../../cdr/adapters/suno/sunoFittingMeasureProjections', async (importOriginal) => {
  const actual = await importOriginal<typeof FittingMeasureProjections>()
  return { ...actual, buildFittingMeasureFromClinicalAction }
})

import {
  emptyNoahClinicalUpsertCounters,
  upsertMeasureRow,
  upsertNoahClinicalAction,
} from '../noahClinicalUpsert'

const richEars = [
  {
    earSide: 'left',
    tonePoints: [
      { frequencyHz: 500, levelDb: 20, status: 'Normal', masked: false },
      { frequencyHz: 1000, levelDb: 25, status: 'Normal', masked: false },
    ],
  },
]

const thinEars = [
  {
    earSide: 'left',
    tonePoints: [{ frequencyHz: 1000, levelDb: 25, status: 'Normal', masked: false }],
  },
]

const SUNO_UUID = '11111111-1111-1111-1111-111111111111'
const observedAt = new Date('2024-12-20T21:16:01.000Z')

const capture: SunoNoahActionSlimCapture = {
  id: 1,
  action_id: SUNO_UUID,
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
}

function org(): Org {
  return { id: 8, ehrSystem: 1 } as Org
}

function patient(): CdrPatient {
  return { id: 486 } as CdrPatient
}

function run(): CdrIngestionRun {
  return { id: '50', actorUserId: null } as CdrIngestionRun
}

function measureResult(data: Record<string, unknown>, ehrId = SUNO_UUID) {
  return {
    partial: {
      ehrId,
      classCode: 'DIAG',
      typeCode: 'AUDG',
      data,
      dataSchemaVersion: 1,
      observedAt,
    },
    capture,
    observedAt,
    earSide: 'left' as const,
  }
}

function existingMeasure(overrides: Partial<CdrPatientMeasure> = {}): CdrPatientMeasure {
  return {
    id: '1',
    orgId: 8,
    ehrSystem: 1,
    ehrId: SUNO_UUID,
    classCode: 'DIAG',
    typeCode: 'AUDG',
    data: { ears: richEars, noahStandardVersion: '500' },
    dataSchemaVersion: 1,
    noahSource: 'noah_kb_export',
    visitId: null,
    deviceId: null,
    observedAt,
    ehrCreatedAt: null,
    ehrUpdatedAt: null,
    sourceCaptureId: '10',
    deactivatedAt: null,
    ...overrides,
  } as CdrPatientMeasure
}

function mockManager(stored: { current: CdrPatientMeasure | null }): EntityManager {
  const repo = {
    findOne: async () => stored.current,
    update: async (_criteria: unknown, patch: Partial<CdrPatientMeasure>) => {
      if (stored.current != null) Object.assign(stored.current, patch)
    },
    save: async (row: CdrPatientMeasure) => {
      stored.current = row
      if (row.id == null) row.id = '2'
      return row
    },
    create: (row: Partial<CdrPatientMeasure>) => ({ id: '2', ...row }) as CdrPatientMeasure,
  }
  return {
    getRepository: () => repo,
  } as unknown as EntityManager
}

function storeManager(store: { rows: CdrPatientMeasure[] }): EntityManager {
  let windowStart: Date | undefined
  let windowEnd: Date | undefined
  const qb = {
    where: () => qb,
    andWhere: (_clause: string, params?: Record<string, unknown>) => {
      if (params?.windowStart instanceof Date) windowStart = params.windowStart
      if (params?.windowEnd instanceof Date) windowEnd = params.windowEnd
      return qb
    },
    getMany: async () => {
      if (windowStart != null && windowEnd != null) {
        return store.rows.filter(
          (row) =>
            row.observedAt != null &&
            row.observedAt >= windowStart! &&
            row.observedAt <= windowEnd!,
        )
      }
      return store.rows
    },
  }
  const repo = {
    createQueryBuilder: () => qb,
    findOne: async ({ where }: { where: { ehrId?: string } }) =>
      store.rows.find((row) => row.ehrId === where.ehrId) ?? null,
    update: async (criteria: { id?: string }, patch: Partial<CdrPatientMeasure>) => {
      const row = store.rows.find((item) => item.id === criteria.id)
      if (row != null) Object.assign(row, patch)
    },
    save: async (row: CdrPatientMeasure) => {
      const idx = store.rows.findIndex((r) => r.id === row.id)
      if (idx >= 0) store.rows[idx] = row
      else {
        if (row.id == null) row.id = String(store.rows.length + 10)
        store.rows.push(row)
      }
      return row
    },
    create: (row: Partial<CdrPatientMeasure>) =>
      ({ id: String(store.rows.length + 10), ...row }) as CdrPatientMeasure,
  }
  return { getRepository: () => repo } as unknown as EntityManager
}

function dataSourceFor(manager: EntityManager): DataSource {
  return {
    transaction: async <T>(fn: (m: EntityManager) => Promise<T>) => fn(manager),
  } as unknown as DataSource
}

function kbClinical(): NoahClinicalAction {
  return {
    source: 'noah_kb_export',
    canonicalEhrId: 'noah-kb:abc',
    dataType: 1,
    typeOfData: 'Audiogram',
    actionDescription: 'Pure tone audiometry',
    actionDate: observedAt,
    sessionDate: null,
    noahPatientGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    sunoRowId: null,
    actionId: null,
    normalized: { ToneThresholdAudiogram: {} },
    sourceUsed: 'noah_kb_export',
    captureFields: {
      id: null,
      action_id: null,
      action_date: '2024-12-20T21:16:01.000Z',
      data_type: 1,
      data_type_display: 'Audiogram',
      session_id: null,
      patient_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    },
  }
}

function sunoAudgClinical(): NoahClinicalAction {
  return {
    source: 'suno_api',
    canonicalEhrId: SUNO_UUID,
    dataType: 1,
    typeOfData: 'Audiogram',
    actionDescription: 'Pure tone audiometry',
    actionDate: observedAt,
    sessionDate: '2024-12-20',
    noahPatientGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    sunoRowId: '1',
    actionId: SUNO_UUID,
    normalized: { ToneThresholdAudiogram: {} },
    sourceUsed: 'decoded_detail_data',
    captureFields: {
      id: 1,
      action_id: SUNO_UUID,
      action_date: '2024-12-20T21:16:01.000Z',
      data_type: 1,
      data_type_display: 'Audiogram',
      session_id: 9,
      patient_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    },
  }
}

function sunoFitgClinical(): NoahClinicalAction {
  return {
    source: 'suno_api',
    canonicalEhrId: SUNO_UUID,
    dataType: 131,
    typeOfData: 'Hearing instrument fitting',
    actionDescription: 'Fitting',
    actionDate: observedAt,
    sessionDate: '2024-12-20',
    noahPatientGuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    sunoRowId: '1',
    actionId: SUNO_UUID,
    normalized: { HearingInstrumentFitting: { '@Version': '500' } },
    sourceUsed: 'decoded_detail_data',
    captureFields: {
      id: 1,
      action_id: SUNO_UUID,
      action_date: '2024-12-20T21:16:01.000Z',
      data_type: 131,
      data_type_display: 'Hearing instrument fitting',
      session_id: 9,
      patient_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    },
  }
}

describe('upsertMeasureRow rank merge', () => {
  beforeEach(() => {
    upsertCdrSourceCapture.mockReset()
    upsertCdrSourceCapture.mockResolvedValue({ captureId: '99', wasNew: true })
    buildMeasureCaptureFromClinicalAction.mockReset()
    buildFittingMeasureFromClinicalAction.mockReset()
  })

  it('a lower-ranked write through upsertMeasureRow cannot clear a populated data key', async () => {
    const stored = { current: existingMeasure() }

    const result = await upsertMeasureRow({
      dataSource: {} as DataSource,
      manager: mockManager(stored),
      org: org(),
      run: run(),
      patient: patient(),
      measureResult: measureResult({ ears: thinEars, noahStandardVersion: '500' }),
      visits: [],
      devicesForMeasures: [],
      auditSource: 'harvest',
      clinicalSource: 'suno_api',
    })

    expect(result.applied).toBe('skip')
    expect(result.wasNew).toBe(true)
    expect(stored.current?.data.ears).toEqual(richEars)
    expect(stored.current?.noahSource).toBe('noah_kb_export')
    expect(stored.current?.sourceCaptureId).toBe('10')
  })

  it('keeps an existing visit and device when a higher-ranked ES row has no link', async () => {
    const stored = {
      current: existingMeasure({
        noahSource: 'suno_api',
        visitId: '77',
        deviceId: 4,
        data: { ears: thinEars },
      }),
    }
    const seen: Array<{ ehrSystem?: number }> = []
    const manager = {
      getRepository: () => ({
        findOne: async ({ where }: { where: { ehrSystem?: number } }) => {
          seen.push(where)
          return stored.current
        },
        update: async (_criteria: unknown, patch: Partial<CdrPatientMeasure>) => {
          if (stored.current != null) Object.assign(stored.current, patch)
        },
        save: async (row: CdrPatientMeasure) => {
          stored.current = row
          return row
        },
        create: (row: Partial<CdrPatientMeasure>) => ({ id: '2', ...row }) as CdrPatientMeasure,
      }),
    } as unknown as EntityManager

    await upsertMeasureRow({
      dataSource: {} as DataSource,
      manager,
      org: org(),
      run: run(),
      patient: { id: 486, ehrSystem: 5 } as CdrPatient,
      measureResult: measureResult({ ears: richEars }),
      visits: [],
      devicesForMeasures: [],
      auditSource: 'noah_es_harvest',
      clinicalSource: 'noah_es_api',
      prewrittenCapture: { captureId: '55', wasNew: true },
    })

    expect(seen[0]?.ehrSystem).toBe(5)
    expect(stored.current?.visitId).toBe('77')
    expect(stored.current?.deviceId).toBe(4)
    expect(stored.current?.noahSource).toBe('noah_es_api')
    expect(upsertCdrSourceCapture).not.toHaveBeenCalled()
  })

  it('a NOAH ES write over a Suno row replaces it', async () => {
    const stored = {
      current: existingMeasure({
        noahSource: 'suno_api',
        data: { ears: thinEars },
        sourceCaptureId: 'suno-1',
      }),
    }
    const result = await upsertMeasureRow({
      dataSource: {} as DataSource,
      manager: mockManager(stored),
      org: org(),
      run: run(),
      patient: { id: 486, ehrSystem: 5 } as CdrPatient,
      measureResult: measureResult({ ears: richEars }),
      visits: [],
      devicesForMeasures: [],
      auditSource: 'noah_es_event',
      clinicalSource: 'noah_es_api',
      prewrittenCapture: { captureId: 'es-1', wasNew: true },
    })
    expect(result.applied).toBe('full')
    expect(stored.current?.noahSource).toBe('noah_es_api')
    expect(stored.current?.data.ears).toEqual(richEars)
    expect(stored.current?.sourceCaptureId).toBe('es-1')
  })

  it('a Suno rewrite with a different capture id and the same data stays a skip', async () => {
    const stored = {
      current: existingMeasure({
        noahSource: 'suno_api',
        data: { ears: richEars },
        sourceCaptureId: 'suno-old',
      }),
    }
    const result = await upsertMeasureRow({
      dataSource: {} as DataSource,
      manager: mockManager(stored),
      org: org(),
      run: run(),
      patient: patient(),
      measureResult: measureResult({ ears: richEars }),
      visits: [],
      devicesForMeasures: [],
      auditSource: 'suno_harvest',
      clinicalSource: 'suno_api',
      prewrittenCapture: { captureId: 'suno-new', wasNew: false },
    })
    expect(result.applied).toBe('skip')
    expect(stored.current?.sourceCaptureId).toBe('suno-old')
    expect(stored.current?.data.ears).toEqual(richEars)
  })

  it('restores capture A after B when the same NOAH ES record is written again', async () => {
    const stored = {
      current: existingMeasure({
        noahSource: 'noah_es_api',
        data: { ears: thinEars, label: 'A' },
        sourceCaptureId: 'cap-a',
      }),
    }
    const manager = mockManager(stored)
    const write = (captureId: string, label: string) =>
      upsertMeasureRow({
        dataSource: {} as DataSource,
        manager,
        org: org(),
        run: run(),
        patient: { id: 486, ehrSystem: 5 } as CdrPatient,
        measureResult: measureResult({ ears: richEars, label }),
        visits: [],
        devicesForMeasures: [],
        auditSource: 'noah_es_event',
        clinicalSource: 'noah_es_api',
        prewrittenCapture: { captureId, wasNew: false },
      })
    await write('cap-b', 'B')
    expect(stored.current?.sourceCaptureId).toBe('cap-b')
    expect(stored.current?.data).toMatchObject({ label: 'B' })
    const again = await write('cap-a', 'A')
    expect(again.applied).toBe('full')
    expect(stored.current?.sourceCaptureId).toBe('cap-a')
    expect(stored.current?.data).toMatchObject({ label: 'A' })
  })

  it('stamps noah_source from clinical.source on insert', async () => {
    const stored = { current: null as CdrPatientMeasure | null }

    const result = await upsertMeasureRow({
      dataSource: {} as DataSource,
      manager: mockManager(stored),
      org: org(),
      run: run(),
      patient: patient(),
      measureResult: measureResult({ ears: richEars }),
      visits: [],
      devicesForMeasures: [],
      auditSource: 'noah_kb_import',
      clinicalSource: 'noah_kb_export',
    })

    expect(result.applied).toBe('full')
    expect(stored.current?.noahSource).toBe('noah_kb_export')
    expect(stored.current?.data.ears).toEqual(richEars)
  })
})

describe('KB content-dedup identity then rank', () => {
  beforeEach(() => {
    upsertCdrSourceCapture.mockReset()
    upsertCdrSourceCapture.mockResolvedValue({ captureId: '99', wasNew: true })
    buildMeasureCaptureFromClinicalAction.mockReset()
    buildFittingMeasureFromClinicalAction.mockReset()
  })

  it('adopts a Suno UUID and rank-merges a richer KB blob onto the thinner row', async () => {
    const store = {
      rows: [
        existingMeasure({
          noahSource: 'suno_api',
          data: { ears: thinEars, noahStandardVersion: '500' },
        }),
      ],
    }
    const manager = storeManager(store)

    buildMeasureCaptureFromClinicalAction.mockReturnValue(
      measureResult({ ears: richEars, noahStandardVersion: '500' }, 'noah-kb:abc'),
    )

    const counters = emptyNoahClinicalUpsertCounters()
    await upsertNoahClinicalAction({
      dataSource: dataSourceFor(manager),
      org: org(),
      run: run(),
      patient: patient(),
      clinical: kbClinical(),
      scope: { clinicalMeasures: true, fitgMeasures: false, deviceEnrichment: false },
      visits: [],
      devicesForMeasures: [],
      counters,
      auditSource: 'noah_kb_import',
    })

    expect(store.rows).toHaveLength(1)
    expect(store.rows[0]?.ehrId).toBe(SUNO_UUID)
    expect(store.rows[0]?.data.ears).toEqual(richEars)
    expect(store.rows[0]?.noahSource).toBe('noah_kb_export')
    expect(store.rows[0]?.sourceCaptureId).toBe('99')
    expect(counters.measuresWritten).toBe(1)
    expect(counters.written).toBe(1)
  })
})

describe('measure write counters follow fact apply, not capture wasNew', () => {
  beforeEach(() => {
    upsertCdrSourceCapture.mockReset()
    upsertCdrSourceCapture.mockResolvedValue({ captureId: '99', wasNew: true })
    buildMeasureCaptureFromClinicalAction.mockReset()
    buildFittingMeasureFromClinicalAction.mockReset()
  })

  it('a no-op lower-rank harvest does not increment measuresWritten', async () => {
    const store = { rows: [existingMeasure()] }
    const manager = storeManager(store)

    buildMeasureCaptureFromClinicalAction.mockReturnValue(
      measureResult({ ears: thinEars, noahStandardVersion: '500' }),
    )

    const counters = emptyNoahClinicalUpsertCounters()
    await upsertNoahClinicalAction({
      dataSource: dataSourceFor(manager),
      org: org(),
      run: run(),
      patient: patient(),
      clinical: sunoAudgClinical(),
      scope: { clinicalMeasures: true, fitgMeasures: false, deviceEnrichment: false },
      visits: [],
      devicesForMeasures: [],
      counters,
      auditSource: 'harvest',
    })

    expect(store.rows[0]?.data.ears).toEqual(richEars)
    expect(store.rows[0]?.noahSource).toBe('noah_kb_export')
    expect(counters.measuresWritten).toBe(0)
    expect(counters.written).toBe(0)
  })
})

describe('FITG rank merge through upsertNoahClinicalAction', () => {
  beforeEach(() => {
    upsertCdrSourceCapture.mockReset()
    upsertCdrSourceCapture.mockResolvedValue({ captureId: '99', wasNew: true })
    buildMeasureCaptureFromClinicalAction.mockReset()
    buildFittingMeasureFromClinicalAction.mockReset()
  })

  it('a lower-ranked FITG write cannot clear a populated data key and still fills a missing one', async () => {
    const fitgEhrId = `${SUNO_UUID}:fitg`
    const store = {
      rows: [
        existingMeasure({
          ehrId: fitgEhrId,
          classCode: 'VERI',
          typeCode: 'FITG',
          data: { payload: { gain: 12 }, noahStandardVersion: '500' },
        }),
      ],
    }
    const manager = storeManager(store)

    buildFittingMeasureFromClinicalAction.mockReturnValue({
      partial: {
        ehrId: fitgEhrId,
        classCode: 'VERI',
        typeCode: 'FITG',
        data: {
          payload: { gain: 1 },
          noahStandardVersion: '500',
          privateBlobEnrichment: { format: 2 },
        },
        dataSchemaVersion: 1,
        observedAt,
      },
      capture: { ...capture, data_type: 131, action_id: SUNO_UUID },
      observedAt,
      earSide: 'left' as const,
    })

    const counters = emptyNoahClinicalUpsertCounters()
    await upsertNoahClinicalAction({
      dataSource: dataSourceFor(manager),
      org: org(),
      run: run(),
      patient: patient(),
      clinical: sunoFitgClinical(),
      scope: { clinicalMeasures: false, fitgMeasures: true, deviceEnrichment: false },
      visits: [],
      devicesForMeasures: [],
      counters,
      auditSource: 'harvest',
    })

    expect(store.rows).toHaveLength(1)
    expect(store.rows[0]?.data.payload).toEqual({ gain: 12 })
    expect(store.rows[0]?.data.privateBlobEnrichment).toEqual({ format: 2 })
    expect(store.rows[0]?.noahSource).toBe('noah_kb_export')
    expect(store.rows[0]?.sourceCaptureId).toBe('10')
    expect(counters.measuresWritten).toBe(1)
    expect(counters.written).toBe(1)
  })
})

describe('QVR-75 carry-forward on upsertMeasureRow when table is unavailable', () => {
  beforeEach(() => {
    upsertCdrSourceCapture.mockReset()
    upsertCdrSourceCapture.mockResolvedValue({ captureId: '99', wasNew: true })
  })

  it('QVR-75-AC14: carries forward only on matching raw level, unit, and lookup key', async () => {
    const storedConvertedEar = {
      earSide: 'left',
      stimulusOutput: 'AC',
      transducer: 'headphone',
      earphoneModel: 'stub-earphone-a',
      tonePoints: [
        {
          frequencyHz: 1000,
          levelDb: 70,
          levelUnit: 'spl',
          status: 'Normal',
          masked: false,
          hearingLevelDbConverted: 59,
          conversion: {
            source: 'ansi_s3_6',
            edition: 'ansi_s3_6_2025',
            tableId: 'stub_not_a_standard',
            tableVersion: '0.0.0-stub',
            lookup: {
              frequencyHz: 1000,
              transducer: 'headphone',
              earphoneModel: 'stub-earphone-a',
            },
          },
        },
      ],
    }

    // 1. Exact match preserves conversion and skips unchanged write on backfill
    const matchingStore = {
      rows: [
        existingMeasure({
          noahSource: 'suno_api',
          data: { noahStandardVersion: '500', ears: [structuredClone(storedConvertedEar)] },
        }),
      ],
    }
    const matchingManager = storeManager(matchingStore)
    const heldRes = await upsertMeasureRow({
      dataSource: dataSourceFor(matchingManager),
      manager: matchingManager,
      org: org(),
      run: run(),
      patient: patient(),
      measureResult: measureResult({
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            transducer: 'headphone',
            earphoneModel: 'stub-earphone-a',
            tonePoints: [
              {
                frequencyHz: 1000,
                levelDb: 70,
                levelUnit: 'spl',
                status: 'Normal',
                masked: false,
                conversionWithheld: { reason: 'table_unavailable' },
              },
            ],
          },
        ],
      }),
      visits: [],
      devicesForMeasures: [],
      auditSource: 'harvest',
      clinicalSource: 'suno_api',
      skipUnchangedAudg: true,
    })
    expect(heldRes.applied).toBe('skip')
    expect(
      (matchingStore.rows[0]?.data.ears as Array<{ tonePoints: Array<Record<string, unknown>> }>)[0]
        ?.tonePoints[0]?.hearingLevelDbConverted,
    ).toBe(59)

    // 2. Changed raw levelDb clears conversion and writes table_unavailable
    const changedRawStore = {
      rows: [
        existingMeasure({
          noahSource: 'suno_api',
          data: { noahStandardVersion: '500', ears: [structuredClone(storedConvertedEar)] },
        }),
      ],
    }
    const changedRawManager = storeManager(changedRawStore)
    await upsertMeasureRow({
      dataSource: dataSourceFor(changedRawManager),
      manager: changedRawManager,
      org: org(),
      run: run(),
      patient: patient(),
      measureResult: measureResult({
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            transducer: 'headphone',
            earphoneModel: 'stub-earphone-a',
            tonePoints: [
              {
                frequencyHz: 1000,
                levelDb: 75,
                levelUnit: 'spl',
                status: 'Normal',
                masked: false,
                conversionWithheld: { reason: 'table_unavailable' },
              },
            ],
          },
        ],
      }),
      visits: [],
      devicesForMeasures: [],
      auditSource: 'harvest',
      clinicalSource: 'suno_api',
    })
    const updatedRawPt = (
      changedRawStore.rows[0]?.data.ears as Array<{ tonePoints: Array<Record<string, unknown>> }>
    )[0]?.tonePoints[0]
    expect(updatedRawPt?.hearingLevelDbConverted).toBeUndefined()
    expect(updatedRawPt?.conversion).toBeUndefined()
    expect(updatedRawPt?.conversionWithheld).toEqual({ reason: 'table_unavailable' })

    // 3. Different earphone model clears conversion instead of copying onto another model
    const changedModelStore = {
      rows: [
        existingMeasure({
          noahSource: 'suno_api',
          data: { noahStandardVersion: '500', ears: [structuredClone(storedConvertedEar)] },
        }),
      ],
    }
    const changedModelManager = storeManager(changedModelStore)
    await upsertMeasureRow({
      dataSource: dataSourceFor(changedModelManager),
      manager: changedModelManager,
      org: org(),
      run: run(),
      patient: patient(),
      measureResult: measureResult({
        noahStandardVersion: '500',
        ears: [
          {
            earSide: 'left',
            stimulusOutput: 'AC',
            transducer: 'headphone',
            earphoneModel: 'different-model',
            tonePoints: [
              {
                frequencyHz: 1000,
                levelDb: 70,
                levelUnit: 'spl',
                status: 'Normal',
                masked: false,
                conversionWithheld: { reason: 'table_unavailable' },
              },
            ],
          },
        ],
      }),
      visits: [],
      devicesForMeasures: [],
      auditSource: 'harvest',
      clinicalSource: 'suno_api',
    })
    const updatedModelPt = (
      changedModelStore.rows[0]?.data.ears as Array<{ tonePoints: Array<Record<string, unknown>> }>
    )[0]?.tonePoints[0]
    expect(updatedModelPt?.hearingLevelDbConverted).toBeUndefined()
    expect(updatedModelPt?.conversionWithheld).toEqual({ reason: 'table_unavailable' })
  })

  it('QVR-75-AC14: two points at one frequency are stored unconverted', async () => {
    const store = {
      rows: [
        existingMeasure({
          noahSource: 'suno_api',
          data: {
            noahStandardVersion: '500',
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
        }),
      ],
    }
    const manager = storeManager(store)
    await upsertMeasureRow({
      dataSource: dataSourceFor(manager),
      manager,
      org: org(),
      run: run(),
      patient: patient(),
      measureResult: measureResult({
        noahStandardVersion: '500',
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
                conversionWithheld: { reason: 'table_unavailable' },
              },
              {
                frequencyHz: 4000,
                levelDb: 75,
                levelUnit: 'spl',
                status: 'Normal',
                masked: false,
                conversionWithheld: { reason: 'table_unavailable' },
              },
            ],
          },
        ],
      }),
      visits: [],
      devicesForMeasures: [],
      auditSource: 'harvest',
      clinicalSource: 'suno_api',
    })

    const pts = (
      store.rows[0]?.data.ears as Array<{ tonePoints: Array<Record<string, unknown>> }>
    )[0]?.tonePoints
    expect(pts).toHaveLength(2)
    for (const pt of pts!) {
      expect(pt.hearingLevelDbConverted).toBeUndefined()
      expect(pt.conversion).toBeUndefined()
      expect(pt.conversionWithheld).toEqual({ reason: 'table_unavailable' })
    }
  })
})
