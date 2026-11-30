import { describe, expect, it } from 'vitest'
import {
  definitionsListResponseClientSchema,
  definitionsListResponseSchema,
  focusSetItemSchema,
  focusSetSchema,
} from '../api/definitions.js'

const sampleItem = {
  id: 'vcp.atp',
  kind: 'kpi' as const,
  version: 1,
  label: 'ATP, all payers',
  unit: 'dollars' as const,
  axis: 'billed' as const,
  plainLanguage: 'Average transaction price across all payers.',
  inputs: ['rule.active-line'],
  fields: [],
  bucketDate: 'issued_at',
  completionClock: 'central',
  grain: 'invoice',
  effectiveDate: '2026-10-21',
  reviewStatus: 'provisional-pending-sme' as const,
  surfaces: ['vcp' as const],
}

const sampleFocusSet = {
  id: 'performance-4-5' as const,
  label: 'Performance 4-5',
  side: 'business' as const,
  items: [
    {
      rank: 1,
      label: 'ATP',
      ids: ['vcp.atp'],
      note: 'Pooled average price.',
    },
  ],
}

describe('definitions response schemas', () => {
  it('rejects unknown top-level keys on strict definitionsListResponseSchema while definitionsListResponseClientSchema strips unknown top-level keys and validates items and focusSets strictly', () => {
    const payload = {
      definitionVersion: 4,
      items: [sampleItem],
      focusSets: [sampleFocusSet],
      futureTopLevelField: { enabled: true },
    }

    const strictResult = definitionsListResponseSchema.safeParse(payload)
    expect(strictResult.success).toBe(false)

    const clientResult = definitionsListResponseClientSchema.safeParse(payload)
    expect(clientResult.success).toBe(true)
    if (clientResult.success) {
      expect(Object.keys(clientResult.data).sort()).toEqual([
        'definitionVersion',
        'focusSets',
        'items',
      ])
      expect(clientResult.data.focusSets).toEqual([sampleFocusSet])
    }

    const badItemExtraKey = definitionsListResponseClientSchema.safeParse({
      definitionVersion: 4,
      items: [{ ...sampleItem, unknownItemField: true }],
      focusSets: [sampleFocusSet],
    })
    expect(badItemExtraKey.success).toBe(false)

    const badFocusExtraKey = definitionsListResponseClientSchema.safeParse({
      definitionVersion: 4,
      items: [sampleItem],
      focusSets: [
        {
          ...sampleFocusSet,
          items: [{ ...sampleFocusSet.items[0], confidence: 'confirmed' }],
        },
      ],
    })
    expect(badFocusExtraKey.success).toBe(false)
  })

  it('defaults missing focusSets and missing item note for rolling-deploy compatibility', () => {
    const legacy = definitionsListResponseSchema.parse({
      definitionVersion: 4,
      items: [sampleItem],
    })
    expect(legacy.focusSets).toEqual([])

    const clientLegacy = definitionsListResponseClientSchema.parse({
      definitionVersion: 4,
      items: [sampleItem],
    })
    expect(clientLegacy.focusSets).toEqual([])

    const itemWithoutNote = focusSetItemSchema.parse({
      rank: 2,
      label: 'Help rate',
      ids: [],
    })
    expect(itemWithoutNote.note).toBe('')
  })

  it('rejects malformed focusSet and focusSetItem fields', () => {
    expect(
      focusSetSchema.safeParse({
        ...sampleFocusSet,
        id: 'unknown-set',
      }).success,
    ).toBe(false)

    expect(
      focusSetSchema.safeParse({
        ...sampleFocusSet,
        side: 'ops',
      }).success,
    ).toBe(false)

    expect(
      focusSetItemSchema.safeParse({
        rank: 0,
        label: 'Invalid rank',
        ids: [],
      }).success,
    ).toBe(false)
  })
})
