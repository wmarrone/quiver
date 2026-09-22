import { describe, expect, it } from 'vitest'
import { SUNO_FEED_KINDS, missingRequiredHeaders, type SunoFeedKind } from '../sunoFeed.js'
import {
  SUNO_FEED_COLUMNS,
  SUNO_FEED_UNMAPPED_COLUMNS,
  sunoFeedDeclaredHeaders,
  sunoFeedRequiredHeaders,
} from '../suno/feedColumns.js'
import { SUNO_FEED_VENDOR_HEADERS } from '../suno/vendorHeaders.js'

describe('suno feed column table', () => {
  it('pins verbatim vendor header counts', () => {
    expect(SUNO_FEED_VENDOR_HEADERS.patient).toHaveLength(51)
    expect(SUNO_FEED_VENDOR_HEADERS.appointment).toHaveLength(31)
    expect(SUNO_FEED_VENDOR_HEADERS.sale).toHaveLength(25)
    expect(SUNO_FEED_VENDOR_HEADERS.line_item).toHaveLength(41)
    expect(SUNO_FEED_VENDOR_HEADERS.payment).toHaveLength(23)
    expect(SUNO_FEED_VENDOR_HEADERS.refund).toHaveLength(25)
    expect(SUNO_FEED_VENDOR_HEADERS.adjustment).toHaveLength(22)
    expect(SUNO_FEED_VENDOR_HEADERS.hearing_aid).toHaveLength(27)
  })

  it('declares no phantom headers and no overlap with the unmapped audit', () => {
    for (const kind of SUNO_FEED_KINDS) {
      const vendor = new Set(SUNO_FEED_VENDOR_HEADERS[kind])
      const declared = sunoFeedDeclaredHeaders(kind)
      const unmapped = SUNO_FEED_UNMAPPED_COLUMNS[kind]
      for (const header of declared) {
        expect(vendor.has(header), `${kind} declared ${header} is not in the vendor set`).toBe(true)
      }
      for (const header of unmapped) {
        expect(vendor.has(header), `${kind} unmapped ${header} is not in the vendor set`).toBe(true)
        expect(declared.includes(header), `${kind} ${header} is both declared and unmapped`).toBe(
          false,
        )
      }
      expect(new Set(declared).size).toBe(declared.length)
      expect(new Set([...declared, ...unmapped]).size).toBe(declared.length + unmapped.length)
    }
  })

  it('covers every vendor column as either declared or deliberately unmapped', () => {
    for (const kind of SUNO_FEED_KINDS) {
      const covered = new Set([
        ...sunoFeedDeclaredHeaders(kind),
        ...SUNO_FEED_UNMAPPED_COLUMNS[kind],
      ])
      for (const header of SUNO_FEED_VENDOR_HEADERS[kind]) {
        expect(covered.has(header), `${kind} vendor column ${header} is neither declared nor unmapped`).toBe(
          true,
        )
      }
    }
  })

  it('requires identity columns plus item_amount on line_item', () => {
    expect(sunoFeedRequiredHeaders('line_item')).toEqual([
      'practice_id',
      'sale_item_id',
      'item_amount',
    ])
    expect(sunoFeedRequiredHeaders('hearing_aid')).toEqual([
      'Product Id',
      'Patient Id',
      'Hearing Aid',
      'Practice Id',
    ])
    expect(missingRequiredHeaders('line_item', ['practice_id', 'sale_item_id'])).toEqual([
      'item_amount',
    ])
  })

  it('records hearing_aid Status and Delivered At as unmapped', () => {
    expect(SUNO_FEED_UNMAPPED_COLUMNS.hearing_aid).toEqual(
      expect.arrayContaining(['Status', 'Delivered At']),
    )
    expect(sunoFeedDeclaredHeaders('hearing_aid')).not.toContain('Status')
    expect(sunoFeedDeclaredHeaders('hearing_aid')).not.toContain('Delivered At')
  })

  it('records adjustment payer_type as unmapped because CdrAdjustment has no column', () => {
    expect(SUNO_FEED_UNMAPPED_COLUMNS.adjustment).toContain('payer_type')
    expect(sunoFeedDeclaredHeaders('adjustment')).not.toContain('payer_type')
  })

  it('does not declare region on payment', () => {
    expect(sunoFeedDeclaredHeaders('payment')).not.toContain('region')
    expect(SUNO_FEED_VENDOR_HEADERS.payment).not.toContain('region')
  })

  it('keeps one table entry per header', () => {
    for (const kind of SUNO_FEED_KINDS) {
      const headers = SUNO_FEED_COLUMNS[kind as SunoFeedKind].map((c) => c.header)
      expect(new Set(headers).size).toBe(headers.length)
    }
  })
})
