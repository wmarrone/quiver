import { describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityManager } from 'typeorm'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import type { CdrPatient } from '../../../entities/CdrPatient'
import type { Org } from '../../../entities/Org'
import {
  NOAH_ES_BASE64_CAP_CHARS,
  NOAH_ES_CAPTURE_STRING_CAP_BYTES,
} from '../../../cdr/adapters/noahEs/noahEsLimits'
import { emptyNoahEsHarvestCounts } from '../noahEsHarvestLoop'
import { harvestErrorsSummary, harvestRunSummary } from '../NoahEsHarvestService'
import { hashNoahEsCapture, hashRefusedCapture } from '../noahEsCapturePayload'
import { readNoahEsActionDataType, upsertNoahEsActionLocator } from '../noahEsActionLocator'
import { writeNoahEsAction } from '../noahEsActionWrite'

const upsertCapture = vi.hoisted(() =>
  vi.fn(async (_manager: unknown, _input: unknown) => ({
    captureId: '9',
    wasNew: true as boolean,
    slug: '9',
  })),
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

  it('stores a base64 rejection, counts it on the harvest summary, and logs no payload', async () => {
    upsertCapture.mockClear()
    const marker = 'PAYLOAD_MARKER_DO_NOT_LOG'
    const over = `${'A'.repeat(NOAH_ES_BASE64_CAP_CHARS)}${marker}`
    const counts = emptyNoahEsHarvestCounts()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const dataSource = {
      transaction: async (fn: (manager: EntityManager) => Promise<unknown>) => {
        const manager = {
          query: async () => [
            { id: 7, ehrSystem: 1, noahDeletedAt: null, noahMergedIntoPatientId: null },
          ],
          getRepository: () => ({ find: async () => [], findOne: async () => null }),
        } as unknown as EntityManager
        return fn(manager)
      },
    } as unknown as DataSource
    try {
      const outcome = await writeNoahEsAction({
        dataSource,
        org: { id: 3 } as Org,
        run: { id: '11' } as CdrIngestionRun,
        patient: { id: 7 } as CdrPatient,
        actionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        body: {
          ...JOURNAL,
          description: marker,
          data: { legacyData: { base64EncodedData: over } },
        },
        counts,
        sessionId: null,
        moveKbMeasure: false,
      })
      expect(outcome).toBe('capture_only')
      const stored = upsertCapture.mock.calls.at(-1)?.[1] as {
        parseRejections?: Array<{ reason: string; byteSize: number }>
        rawPayload: unknown
      }
      expect(stored.parseRejections).toEqual([
        expect.objectContaining({
          status: 'parse_rejected',
          reason: 'base64_over_cap',
          byteSize: over.length,
        }),
      ])
      expect(JSON.stringify(stored.parseRejections)).not.toContain(marker)
      expect(counts.parseRejected.base64_over_cap).toBe(1)
      const summary = harvestErrorsSummary(counts) as {
        noah_es: { parseRejected: { base64_over_cap: number } }
      }
      expect(summary.noah_es.parseRejected.base64_over_cap).toBe(1)
      expect(
        harvestRunSummary({
          status: 'succeeded',
          errorsSummary: summary,
        } as unknown as CdrIngestionRun)?.parseRejected.base64_over_cap,
      ).toBe(1)
      const logged = JSON.stringify(spy.mock.calls)
      expect(logged).toContain('[noah-es] parse_rejected')
      expect(logged).toContain('base64_over_cap')
      expect(logged).toContain('"captureSlug":"9"')
      expect(logged).not.toContain(marker)
      expect(logged).not.toContain(over.slice(0, 32))
    } finally {
      spy.mockRestore()
    }
  })

  it('does not count or log a rejection when the write rolls back', async () => {
    upsertCapture.mockClear()
    supersede.mockReset()
    supersede.mockRejectedValueOnce(new Error('projection failed'))
    const marker = 'PAYLOAD_MARKER_DO_NOT_LOG'
    const over = `${'A'.repeat(NOAH_ES_BASE64_CAP_CHARS)}${marker}`
    const counts = emptyNoahEsHarvestCounts()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const dataSource = {
      transaction: async (fn: (manager: EntityManager) => Promise<unknown>) => {
        const manager = {
          query: async () => [
            { id: 7, ehrSystem: 1, noahDeletedAt: null, noahMergedIntoPatientId: null },
          ],
          getRepository: () => ({ find: async () => [], findOne: async () => null }),
        } as unknown as EntityManager
        return fn(manager)
      },
    } as unknown as DataSource
    try {
      const outcome = await writeNoahEsAction({
        dataSource,
        org: { id: 3 } as Org,
        run: { id: '11' } as CdrIngestionRun,
        patient: { id: 7 } as CdrPatient,
        actionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        body: {
          ...JOURNAL,
          description: marker,
          data: { legacyData: { base64EncodedData: over } },
        },
        counts,
        sessionId: null,
        moveKbMeasure: false,
      })
      expect(outcome).toBe('failed')
      expect(counts.parseRejected.base64_over_cap).toBe(0)
      const logged = JSON.stringify(spy.mock.calls)
      expect(logged).not.toContain('[noah-es] parse_rejected')
      expect(logged).not.toContain(marker)
    } finally {
      spy.mockRestore()
    }
  })

  it('does not count or log a rejection when the payload hash was already stored', async () => {
    upsertCapture.mockReset()
    upsertCapture.mockResolvedValue({
      captureId: '9',
      wasNew: false,
      slug: 'capslug0123456789abcd',
    })
    const marker = 'PAYLOAD_MARKER_DO_NOT_LOG'
    const over = `${'A'.repeat(NOAH_ES_BASE64_CAP_CHARS)}${marker}`
    const counts = emptyNoahEsHarvestCounts()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const dataSource = {
      transaction: async (fn: (manager: EntityManager) => Promise<unknown>) => {
        const manager = {
          query: async () => [
            { id: 7, ehrSystem: 1, noahDeletedAt: null, noahMergedIntoPatientId: null },
          ],
          getRepository: () => ({ find: async () => [], findOne: async () => null }),
        } as unknown as EntityManager
        return fn(manager)
      },
    } as unknown as DataSource
    try {
      const outcome = await writeNoahEsAction({
        dataSource,
        org: { id: 3 } as Org,
        run: { id: '11' } as CdrIngestionRun,
        patient: { id: 7 } as CdrPatient,
        actionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        body: {
          ...JOURNAL,
          description: marker,
          data: { legacyData: { base64EncodedData: over } },
        },
        counts,
        sessionId: null,
        moveKbMeasure: false,
      })
      expect(outcome).toBe('capture_only')
      expect(counts.parseRejected.base64_over_cap).toBe(0)
      expect(JSON.stringify(spy.mock.calls)).not.toContain('[noah-es] parse_rejected')
    } finally {
      spy.mockRestore()
      upsertCapture.mockReset()
      upsertCapture.mockResolvedValue({ captureId: '9', wasNew: true, slug: '9' })
    }
  })

  it('stores a refused capture without superseding the last good payload', async () => {
    upsertCapture.mockReset()
    supersede.mockReset()
    upsertCapture.mockResolvedValue({
      captureId: '44',
      wasNew: true,
      slug: 'newslug0123456789abcd',
    })
    const chunk = 'h'.repeat(NOAH_ES_CAPTURE_STRING_CAP_BYTES)
    const body = { a: chunk, b: chunk, c: chunk }
    const counts = emptyNoahEsHarvestCounts()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const prior = {
      id: '8',
      slug: 'priorslug0123456789ab',
      rawPayload: { keep: true },
      parseRejectionsJson: null,
    }
    const updates: string[] = []
    const dataSource = {
      transaction: async (fn: (manager: EntityManager) => Promise<unknown>) => {
        const manager = {
          query: async (sql: string) => {
            updates.push(sql)
            return [{ id: 7, ehrSystem: 1, noahDeletedAt: null, noahMergedIntoPatientId: null }]
          },
          getRepository: () => ({
            find: async () => [],
            findOne: async () => prior,
          }),
        } as unknown as EntityManager
        return fn(manager)
      },
    } as unknown as DataSource
    const outcome = await writeNoahEsAction({
      dataSource,
      org: { id: 3 } as Org,
      run: { id: '11' } as CdrIngestionRun,
      patient: { id: 7 } as CdrPatient,
      actionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      body,
      counts,
      sessionId: null,
      moveKbMeasure: false,
    })
    expect(outcome).toBe('capture_only')
    expect(supersede).not.toHaveBeenCalled()
    const stored = upsertCapture.mock.calls[0]?.[1] as {
      rawPayload: unknown
      restoreCurrentPayload?: boolean
      payloadHash: string
      parseRejections?: Array<{ reason: string }>
    }
    expect(stored.rawPayload).toBeNull()
    expect(stored.restoreCurrentPayload).toBe(false)
    expect(stored.parseRejections?.some((row) => row.reason === 'over_capture_total_cap')).toBe(
      true,
    )
    expect(stored.payloadHash).toBe(
      hashRefusedCapture(JSON.stringify({ a: chunk, b: chunk, c: chunk })).hex,
    )
    expect(
      updates.some((sql) => sql.includes('WHERE id = ?') && sql.includes('superseded_at')),
    ).toBe(true)
    expect(updates.some((sql) => sql.includes('parse_rejections_json'))).toBe(true)
    expect(counts.parseRejected.over_capture_total_cap).toBe(1)
    const logged = JSON.stringify(spy.mock.calls)
    expect(logged).toContain('priorslug0123456789ab')
    expect(logged).not.toContain('hhhhhhhh')
    spy.mockRestore()
    upsertCapture.mockReset()
    upsertCapture.mockResolvedValue({ captureId: '9', wasNew: true, slug: '9' })
  })
})
