import { describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityManager } from 'typeorm'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { CdrPatient } from '../../../entities/CdrPatient'
import type { Org } from '../../../entities/Org'
import { emptyNoahEsHarvestCounts } from '../noahEsHarvestLoop'
import { hashNoahEsCapture } from '../noahEsCapturePayload'
import { readNoahEsActionDataType, upsertNoahEsActionLocator } from '../noahEsActionLocator'
import { writeNoahEsAction } from '../noahEsActionWrite'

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
})
