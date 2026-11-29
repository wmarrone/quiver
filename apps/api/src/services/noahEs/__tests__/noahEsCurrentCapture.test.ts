import { describe, expect, it, vi } from 'vitest'
import type { EntityManager } from 'typeorm'
import type { NoahParseRejection } from '@quiver/types'
import {
  mergeRejections,
  NOAH_ES_KEPT_REJECTIONS_MAX,
  placeNoahEsCapture,
} from '../noahEsCurrentCapture'

vi.mock('../../cdr/CdrCaptureUpsert', () => ({
  upsertCdrSourceCapture: async () => ({
    captureId: '44',
    wasNew: true,
    slug: 'refusedslug0123456789',
  }),
}))

function rejection(byteSize: number): NoahParseRejection {
  return { status: 'parse_rejected', reason: 'over_capture_total_cap', byteSize }
}

describe('the rejection list on a kept capture row', () => {
  it('keeps only the five most recent distinct rejections', () => {
    expect(NOAH_ES_KEPT_REJECTIONS_MAX).toBe(5)
    const existing = [1, 2, 3, 4, 5].map(rejection)
    const merged = mergeRejections(existing, [rejection(6), rejection(7)])
    expect(merged.map((row) => row.byteSize)).toEqual([3, 4, 5, 6, 7])
    expect(mergeRejections(existing, [rejection(3)]).map((row) => row.byteSize)).toEqual([
      1, 2, 3, 4, 5,
    ])
    const long = Array.from({ length: 9 }, (_, index) => rejection(index + 1))
    expect(mergeRejections(long, []).map((row) => row.byteSize)).toEqual([5, 6, 7, 8, 9])
  })

  it('writes the trimmed list onto the kept row when another refusal arrives', async () => {
    const writes: Array<{ sql: string; params: unknown[] }> = []
    const prior = {
      id: '8',
      slug: 'priorslug0123456789ab',
      parseRejectionsJson: [1, 2, 3, 4, 5].map(rejection),
    }
    const manager = {
      query: async (sql: string, params: unknown[]) => {
        writes.push({ sql, params })
        return []
      },
      getRepository: () => ({ findOne: async () => prior }),
    } as unknown as EntityManager

    const placed = await placeNoahEsCapture(manager, {
      refused: true,
      orgId: 3,
      ehrSystem: 1,
      ehrRecordKind: 'patient_action',
      ehrRecordId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      payloadHash: 'f'.repeat(64),
      hashVersion: 1,
      rawPayload: null,
      parseRejections: [rejection(6)],
      runId: '11',
    })

    expect(placed.captureId).toBe('8')
    expect(placed.keptPriorPayload).toBe(true)
    const update = writes.find((call) => call.sql.includes('parse_rejections_json'))
    const stored = JSON.parse(String(update?.params[0])) as NoahParseRejection[]
    expect(stored.map((row) => row.byteSize)).toEqual([2, 3, 4, 5, 6])
  })
})
