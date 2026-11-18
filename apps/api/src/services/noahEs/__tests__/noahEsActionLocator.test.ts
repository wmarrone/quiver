import { describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityManager } from 'typeorm'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { CdrPatient } from '../../../entities/CdrPatient'
import type { Org } from '../../../entities/Org'
import { CdrPatientMeasure } from '../../../entities/CdrPatientMeasure'
import { emptyNoahEsHarvestCounts } from '../noahEsHarvestLoop'
import { hashNoahEsCapture } from '../noahEsCapturePayload'
import { readNoahEsActionDataType, upsertNoahEsActionLocator } from '../noahEsActionLocator'
import { writeNoahEsAction } from '../noahEsActionWrite'
import { setActiveAudgReferenceTableForTests } from '../../../cdr/audiogram/splConversion/referenceTable'

const upsertCapture = vi.hoisted(() =>
  vi.fn(async (_manager: unknown, _input: unknown) => ({ captureId: '9', wasNew: true })),
)
const supersede = vi.hoisted(() => vi.fn(async (_manager: unknown, _input: unknown) => undefined))

vi.mock('../../cdr/CdrCaptureUpsert', () => ({
  upsertCdrSourceCapture: (manager: unknown, input: unknown) => upsertCapture(manager, input),
  supersedePriorNoahEsCaptures: (manager: unknown, input: unknown) => supersede(manager, input),
}))

const JOURNAL = {
  actionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  dataTypeCode: 256,
  description: 'Journal',
  data: {
    legacyData: {
      base64EncodedData: Buffer.from('<Journal>note</Journal>', 'utf8').toString('base64'),
    },
  },
}

describe('noah es action locator', () => {
  it('upserts the patient and session without putting them in the payload hash', async () => {
    const queries: Array<{ sql: string; params: unknown[] }> = []
    const manager = {
      query: async (sql: string, params: unknown[]) => {
        queries.push({ sql, params })
      },
    } as unknown as EntityManager
    await upsertNoahEsActionLocator(manager, {
      orgId: 3,
      actionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      patientId: 7,
      sessionId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      dataType: 256,
    })
    expect(queries[0]?.sql).toContain('INSERT INTO noah_es_action_locator')
    expect(queries[0]?.sql).not.toContain('raw_payload')
    expect(queries[0]?.params).toEqual([
      3,
      'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      7,
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      256,
    ])
    expect(hashNoahEsCapture(JOURNAL).hex).toBe(hashNoahEsCapture({ ...JOURNAL }).hex)
    expect(readNoahEsActionDataType(JOURNAL)).toBe(256)
  })

  it('writes the locator in the capture transaction and rolls it back when the transaction throws', async () => {
    upsertCapture.mockClear()
    supersede.mockReset()
    supersede.mockRejectedValueOnce(new Error('projection failed'))
    let committed = false
    const attempted: string[] = []
    const dataSource = {
      transaction: async (fn: (manager: EntityManager) => Promise<unknown>) => {
        const manager = {
          query: async (sql: string) => {
            attempted.push(sql)
            return []
          },
          getRepository: () => ({
            find: async () => [],
            findOne: async () => null,
            save: async () => undefined,
          }),
        } as unknown as EntityManager
        const result = await fn(manager)
        committed = true
        return result
      },
    } as unknown as DataSource
    const outcome = await writeNoahEsAction({
      dataSource,
      org: { id: 3 } as Org,
      run: { id: '11' } as CdrIngestionRun,
      patient: { id: 7 } as CdrPatient,
      actionId: 'BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB',
      body: JOURNAL,
      counts: emptyNoahEsHarvestCounts(),
      sessionId: 'CCCCCCCC-CCCC-CCCC-CCCC-CCCCCCCCCCCC',
      moveKbMeasure: false,
    })
    expect(outcome).toBe('failed')
    expect(committed).toBe(false)
    expect(attempted.some((sql) => sql.includes('noah_es_action_locator'))).toBe(true)
    expect(upsertCapture).toHaveBeenCalled()
    const stored = upsertCapture.mock.calls[0]?.[1] as unknown as {
      payloadHash: string
      rawPayload: unknown
    }
    expect(stored.payloadHash).toBe(hashNoahEsCapture(stored.rawPayload).hex)
    expect(JSON.stringify(stored.rawPayload)).not.toContain('patientId')
  })

  it('commits the locator for a capture-only journal', async () => {
    upsertCapture.mockClear()
    supersede.mockReset()
    supersede.mockResolvedValue(undefined)
    let committed = false
    const attempted: string[] = []
    const dataSource = {
      transaction: async (fn: (manager: EntityManager) => Promise<unknown>) => {
        const manager = {
          query: async (sql: string, params: unknown[]) => {
            attempted.push(`${sql} ${JSON.stringify(params)}`)
            return []
          },
          getRepository: () => ({ find: async () => [], findOne: async () => null }),
        } as unknown as EntityManager
        const result = await fn(manager)
        committed = true
        return result
      },
    } as unknown as DataSource
    const outcome = await writeNoahEsAction({
      dataSource,
      org: { id: 3 } as Org,
      run: { id: '11' } as CdrIngestionRun,
      patient: { id: 7 } as CdrPatient,
      actionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      body: JOURNAL,
      counts: emptyNoahEsHarvestCounts(),
      sessionId: null,
      moveKbMeasure: true,
    })
    expect(outcome).toBe('capture_only')
    expect(committed).toBe(true)
    expect(
      attempted.some((sql) => sql.includes('noah_es_action_locator') && sql.includes('256')),
    ).toBe(true)
  })

  it('QVR-75-AC14: noah es write keeps a matching conversion when the table is unavailable', async () => {
    setActiveAudgReferenceTableForTests(null)
    upsertCapture.mockClear()
    upsertCapture.mockResolvedValue({ captureId: '12', wasNew: true })
    supersede.mockReset()
    supersede.mockResolvedValue(undefined)

    const himsaXml = `<?xml version="1.0" encoding="utf-8"?>
<HIMSAAudiometricStandard Version="500">
  <ToneThresholdAudiogram>
    <EarSide>Left</EarSide>
    <AudMeasurementConditions>
      <StimulusSignalOutput>InsertPhoneLeft</StimulusSignalOutput>
      <StimulusdBWeighting>SPL</StimulusdBWeighting>
    </AudMeasurementConditions>
    <TonePoints>
      <StimulusFrequency>4000</StimulusFrequency>
      <StimulusLevel>70</StimulusLevel>
      <TonePointStatus>Normal</TonePointStatus>
      <Masked>false</Masked>
    </TonePoints>
  </ToneThresholdAudiogram>
</HIMSAAudiometricStandard>`

    const existingMeasureRow = {
      id: 21,
      orgId: 3,
      ehrSystem: 2,
      ehrId: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      noahSource: 'noah_es_api',
      visitId: null,
      deviceId: null,
      observedAt: new Date('2025-01-10T10:00:00Z'),
      ehrCreatedAt: null,
      ehrUpdatedAt: null,
      sourceCaptureId: '11',
      deactivatedAt: null,
      ehrSessionId: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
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

    const dataSource = {
      transaction: async (fn: (manager: EntityManager) => Promise<unknown>) => {
        const manager = {
          query: async (sql: string) =>
            sql.includes('FROM cdr_patient')
              ? [{ id: 7, ehrSystem: 2, noahDeletedAt: null, noahMergedIntoPatientId: null }]
              : [],
          getRepository: (entity: unknown) => {
            if (entity === CdrPatientMeasure) {
              return {
                findOne: async () => existingMeasureRow,
                find: async () => [existingMeasureRow],
                update: async (
                  _where: unknown,
                  patch: { data?: typeof existingMeasureRow.data },
                ) => {
                  if (patch.data != null) existingMeasureRow.data = patch.data
                },
              }
            }
            return { find: async () => [], findOne: async () => null }
          },
        } as unknown as EntityManager
        return fn(manager)
      },
    } as unknown as DataSource

    const outcome = await writeNoahEsAction({
      dataSource,
      org: { id: 3, ehrSystem: 2 } as Org,
      run: { id: '11', actorUserId: null } as CdrIngestionRun,
      patient: { id: 7, ehrSystem: 2 } as CdrPatient,
      actionId: 'DDDDDDDD-DDDD-DDDD-DDDD-DDDDDDDDDDDD',
      body: {
        actionId: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
        dataTypeCode: 1,
        actionDate: '2025-01-10T10:00:00Z',
        description: 'Audiogram',
        data: {
          legacyData: {
            base64EncodedData: Buffer.from(himsaXml, 'utf8').toString('base64'),
          },
        },
      },
      counts: emptyNoahEsHarvestCounts(),
      sessionId: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      moveKbMeasure: false,
    })

    expect(outcome).toBe('measure')
    const writtenPt = existingMeasureRow.data.ears[0]?.tonePoints[0]
    expect(writtenPt?.hearingLevelDbConverted).toBe(26)
    expect(writtenPt?.conversion).toEqual({
      source: 'ansi_s3_6',
      edition: 'ansi_s3_6_2025',
      tableId: 'stub_not_a_standard',
      tableVersion: '0.0.0-stub',
      lookup: { frequencyHz: 4000, transducer: 'insert' },
    })
  })
})
