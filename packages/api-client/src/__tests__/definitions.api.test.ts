import { describe, expect, it } from 'vitest'
import type { ApiRequester } from '../client.js'
import { createDefinitionsApi } from '../definitions.js'

const sampleItem = {
  id: 'vcp.atp',
  kind: 'kpi',
  version: 1,
  label: 'ATP, all payers',
  unit: 'dollars',
  axis: 'billed',
  plainLanguage: 'Average transaction price across all payers.',
  inputs: [],
  fields: [],
  bucketDate: 'issued_at',
  completionClock: 'central',
  grain: 'invoice',
  effectiveDate: '2026-10-21',
  reviewStatus: 'provisional-pending-sme',
  surfaces: ['vcp'],
}

function requester(body: unknown): ApiRequester {
  return {
    async request() {
      return body
    },
    getHttpContext() {
      throw new Error('unused')
    },
  } as ApiRequester
}

describe('definitions api client', () => {
  it('parses definitions response with focusSets, strips unknown top-level keys, defaults missing focusSets/note, and rejects malformed items or focusSets', async () => {
    const withFocusAndExtra = await createDefinitionsApi(
      requester({
        definitionVersion: 4,
        items: [sampleItem],
        focusSets: [
          {
            id: 'performance-4-5',
            label: 'Performance 4-5',
            side: 'business',
            items: [{ rank: 1, label: 'ATP', ids: ['vcp.atp'], note: 'All payers.' }],
          },
        ],
        futureServerMetadata: 'ignored',
      }),
    ).list()

    expect(Object.keys(withFocusAndExtra).sort()).toEqual([
      'definitionVersion',
      'focusSets',
      'items',
    ])
    expect(withFocusAndExtra.focusSets[0]?.items[0]?.note).toBe('All payers.')

    const withoutFocusSets = await createDefinitionsApi(
      requester({
        definitionVersion: 4,
        items: [sampleItem],
      }),
    ).list()
    expect(withoutFocusSets.focusSets).toEqual([])

    const withoutNote = await createDefinitionsApi(
      requester({
        definitionVersion: 4,
        items: [sampleItem],
        focusSets: [
          {
            id: 'care-4-5',
            label: 'Care 4-5',
            side: 'clinical',
            items: [{ rank: 1, label: 'Patient satisfaction', ids: [] }],
          },
        ],
      }),
    ).list()
    expect(withoutNote.focusSets[0]?.items[0]?.note).toBe('')

    await expect(
      createDefinitionsApi(
        requester({
          definitionVersion: 4,
          items: [{ ...sampleItem, unknownField: 'bad' }],
          focusSets: [],
        }),
      ).list(),
    ).rejects.toThrow()

    await expect(
      createDefinitionsApi(
        requester({
          definitionVersion: 4,
          items: [sampleItem],
          focusSets: [
            {
              id: 'performance-4-5',
              label: 'Performance 4-5',
              side: 'business',
              items: [{ rank: 1, label: 'ATP', ids: ['vcp.atp'], confidence: 'confirmed' }],
            },
          ],
        }),
      ).list(),
    ).rejects.toThrow()
  })
})
