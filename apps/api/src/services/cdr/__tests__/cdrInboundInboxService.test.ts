import { describe, expect, it } from 'vitest'
import { SUNO_INBOUND_INBOX_LIST_CAP } from '@quiver/types'
import { createCdrInboundInboxService } from '../cdrInboundInboxService'
import type { SunoSplitObjectStore } from '../sunoSplit/sunoSplitPorts'

function storeWith(keys: string[]): SunoSplitObjectStore {
  return {
    listInboundInbox: async () =>
      keys.map((key, i) => ({
        key,
        lastModified: new Date(Date.UTC(2026, 8, 2, 2, i, 0)),
        size: 10 + i,
        versionId: `v${i}`,
      })),
  } as SunoSplitObjectStore
}

describe('createCdrInboundInboxService', () => {
  it('returns unconfigured when there is no file-relay store', async () => {
    const response = await createCdrInboundInboxService(null).listInbox()
    expect(response).toEqual({
      configured: false,
      objects: [],
      truncated: false,
      listedCount: 0,
    })
  })

  it('filters non-inbound keys and non-csv objects', async () => {
    const response = await createCdrInboundInboxService(
      storeWith([
        'partners/suno/inbound/sale_report_09_02_2026_02_00_00.csv',
        'partners/suno/inbound/notes.txt',
        'cdr/suno/archive/sale_report_09_02_2026_02_00_00.csv/v1',
        'partners/sage/outbound/sale_report_09_02_2026_02_00_00.csv',
        'partners/sage/outbound/input/sale_report_09_02_2026_02_00_00.csv',
        'partners/sage/outbound/output/sale_report_09_02_2026_02_00_00.csv',
        'partners/sage/outbound/error/sale_report_09_02_2026_02_00_00.csv',
      ]),
    ).listInbox()
    expect(response.configured).toBe(true)
    expect(response.objects.map((o) => o.key)).toEqual([
      'partners/suno/inbound/sale_report_09_02_2026_02_00_00.csv',
    ])
  })

  it('truncates loud when List returns more than the JSON cap', async () => {
    const keys = Array.from(
      { length: SUNO_INBOUND_INBOX_LIST_CAP + 5 },
      (_, i) => `partners/suno/inbound/sale_report_${String(i).padStart(3, '0')}.csv`,
    )
    const response = await createCdrInboundInboxService(storeWith(keys)).listInbox()
    expect(response.truncated).toBe(true)
    expect(response.objects).toHaveLength(SUNO_INBOUND_INBOX_LIST_CAP)
    expect(response.listedCount).toBe(SUNO_INBOUND_INBOX_LIST_CAP + 5)
  })
})
