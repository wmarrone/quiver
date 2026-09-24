import { describe, expect, it } from 'vitest'
import {
  SUNO_FEED_KINDS,
  sunoFeedDeclaredHeaders,
  sunoFeedRequiredHeaders,
  type SunoFeedKind,
} from '@quiver/types'
import { hashFeedRowFromMap, type FeedColumnMapEntry } from '../applyFeedColumnMap'
import {
  ADJUSTMENT_FEED_COLUMN_MAP,
  HEARING_AID_FEED_COLUMN_MAP,
  LINE_ITEM_FEED_COLUMN_MAP,
  PATIENT_FEED_COLUMN_MAP,
  PAYMENT_FEED_COLUMN_MAP,
  REFUND_FEED_COLUMN_MAP,
  SALE_FEED_COLUMN_MAP,
  VISIT_FEED_COLUMN_MAP,
} from '../columnMaps'
import {
  hashSunoLineItemFeedRow,
  SUNO_LINE_ITEM_FEED_HASH_VERSION,
  SUNO_REFUND_FEED_HASH_VERSION,
} from '../feedHash'
import { Readable } from 'node:stream'
import { projectCdrLineItemFromSunoFeedRow } from '../projectBillingFeed'
import { streamFeedDataRows } from '../streamFeedFile'

const MAP_BY_KIND: Record<SunoFeedKind, readonly FeedColumnMapEntry[]> = {
  patient: PATIENT_FEED_COLUMN_MAP,
  appointment: VISIT_FEED_COLUMN_MAP,
  sale: SALE_FEED_COLUMN_MAP,
  line_item: LINE_ITEM_FEED_COLUMN_MAP,
  payment: PAYMENT_FEED_COLUMN_MAP,
  refund: REFUND_FEED_COLUMN_MAP,
  adjustment: ADJUSTMENT_FEED_COLUMN_MAP,
  hearing_aid: HEARING_AID_FEED_COLUMN_MAP,
}

describe('feed column maps stay attached to the types table', () => {
  it('every API mapping header is declared on the types-side table', () => {
    for (const kind of SUNO_FEED_KINDS) {
      const declared = new Set(sunoFeedDeclaredHeaders(kind))
      for (const entry of MAP_BY_KIND[kind]) {
        expect(declared.has(entry.header), `${kind} maps undeclared ${entry.header}`).toBe(true)
      }
    }
  })

  it('every hash-true entry changes the row hash when its cell changes', () => {
    for (const kind of SUNO_FEED_KINDS) {
      const map = MAP_BY_KIND[kind]
      const hashed = map.filter((entry) => entry.hash)
      const headers = hashed.map((entry) => entry.header)
      const zeros = headers.map(() => '0')
      const base = hashFeedRowFromMap(headers, zeros, map, 1)
      for (let i = 0; i < headers.length; i++) {
        const mutated = [...zeros]
        mutated[i] = '1'
        const next = hashFeedRowFromMap(headers, mutated, map, 1)
        expect(next.hex, `${kind} hash-true ${headers[i]}`).not.toBe(base.hex)
      }
    }
  })

  it('every required-true types entry is present on the API map', () => {
    for (const kind of SUNO_FEED_KINDS) {
      const mapped = new Set(MAP_BY_KIND[kind].map((e) => e.header))
      for (const header of sunoFeedRequiredHeaders(kind)) {
        expect(mapped.has(header), `${kind} required ${header} missing from API map`).toBe(true)
      }
    }
  })

  it('pins hearing_aid Title Case headers verbatim', () => {
    expect(HEARING_AID_FEED_COLUMN_MAP.map((e) => e.header)).toEqual([
      'Product Id',
      'Patient Id',
      'Has Sale',
      'Sale Id',
      'Sale Item Id',
      'Discarded At',
      'Is Active',
      'Is In Use',
      'Hearing Aid',
      'Practice Id',
    ])
  })
})

describe('line_item hash and invoice totals', () => {
  const headers = [
    'practice_id',
    'sale_item_id',
    'sale_id',
    'item_amount',
    'item_delivered_at',
    'item_updated_at',
    'item_discarded_at',
  ]

  it('two rows differing only in item_delivered_at hash differently at v2', () => {
    const base = ['1663', '1', '9', '115.00', '09/04/2026', '2026-09-04T00:00:00+00:00', '']
    const delivered = ['1663', '1', '9', '115.00', '09/05/2026', '2026-09-04T00:00:00+00:00', '']
    const a = hashSunoLineItemFeedRow(headers, base)
    const b = hashSunoLineItemFeedRow(headers, delivered)
    expect(a.hashVersion).toBe(SUNO_LINE_ITEM_FEED_HASH_VERSION)
    expect(a.hashVersion).toBe(2)
    expect(a.hex).not.toBe(b.hex)
    expect(SUNO_REFUND_FEED_HASH_VERSION).toBe(2)
  })

  it('does not project amount_adjusted from a present vendor column', () => {
    const projected = projectCdrLineItemFromSunoFeedRow(
      [...headers, 'amount_adjusted'],
      ['1663', '1', '9', '115.00', '09/04/2026', '2026-09-04T00:00:00+00:00', '', '12.00'],
    )
    expect('error' in projected).toBe(false)
    if ('error' in projected) return
    expect(projected.totalAmountCents).toBe('11500')
    expect(projected.lineAmountAdjustedCents).toBeUndefined()
  })
})

describe('line_item product codes from vendor labels', () => {
  const headers = [
    'practice_id',
    'sale_item_id',
    'sale_id',
    'item_amount',
    'item_type',
    'item_subtype',
    'item_updated_at',
    'item_discarded_at',
  ]

  function project(itemType: string, itemSubtype: string) {
    return projectCdrLineItemFromSunoFeedRow(headers, [
      '1663',
      '1',
      '9',
      '115.00',
      itemType,
      itemSubtype,
      '2026-09-04T00:00:00+00:00',
      '',
    ])
  }

  it('maps Hearing Aid and Receiver to HAID and RCVR', () => {
    const projected = project('Hearing Aid', 'Receiver')
    expect('error' in projected).toBe(false)
    if ('error' in projected) return
    expect(projected.typeCode).toBe('HAID')
    expect(projected.subtypeCode).toBe('RCVR')
    expect(projected.totalAmountCents).toBe('11500')
  })

  it('omits typeCode when the type label is blank and still projects the row', () => {
    const projected = project('', 'Receiver')
    expect('error' in projected).toBe(false)
    if ('error' in projected) return
    expect(projected).not.toHaveProperty('typeCode')
    expect(projected.subtypeCode).toBe('RCVR')
    expect(projected.totalAmountCents).toBe('11500')
  })

  it('omits typeCode when the type label is unknown and still projects the row', () => {
    const projected = project('Widget', '')
    expect('error' in projected).toBe(false)
    if ('error' in projected) return
    expect(projected).not.toHaveProperty('typeCode')
    expect(projected).not.toHaveProperty('subtypeCode')
    expect(projected.itemType).toBe('Widget')
    expect(projected.totalAmountCents).toBe('11500')
  })
})

describe('invoice totals and header drift', () => {
  it('two feed line items project cents that sum to the invoice total', () => {
    const headers = [
      'practice_id',
      'sale_item_id',
      'sale_id',
      'item_amount',
      'item_updated_at',
      'item_discarded_at',
    ]
    const a = projectCdrLineItemFromSunoFeedRow(headers, [
      '1663',
      '1',
      '9',
      '115.00',
      '2026-09-04T00:00:00+00:00',
      '',
    ])
    const b = projectCdrLineItemFromSunoFeedRow(headers, [
      '1663',
      '2',
      '9',
      '25.00',
      '2026-09-04T00:00:00+00:00',
      '',
    ])
    expect('error' in a).toBe(false)
    expect('error' in b).toBe(false)
    if ('error' in a || 'error' in b) return
    expect(Number(a.totalAmountCents) + Number(b.totalAmountCents)).toBe(14000)
  })

  it('a file missing item_amount yields headerError and imports zero rows', async () => {
    const csv = [
      'practice_id,sale_item_id,sale_id,item_updated_at',
      '1663,1,9,2026-09-04T00:00:00+00:00',
      '1663,2,9,2026-09-04T00:00:00+00:00',
    ].join('\n')
    const streamed = await streamFeedDataRows({
      body: Readable.from([csv]),
      kind: 'line_item',
      resumeAfterRow: null,
      shouldStop: () => false,
      onRow: async () => 'applied',
    })
    expect(streamed.headerError).toBe('missing headers: item_amount')
    expect(streamed.applied).toBe(0)
    expect(streamed.reachedEof).toBe(false)
  })
})
