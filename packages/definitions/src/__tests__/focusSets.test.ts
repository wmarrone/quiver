import type { FocusSet } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { DEFINITIONS } from '../catalog.js'
import { FOCUS_SETS, validateFocusSets } from '../focusSets.js'
import { REMOVED_DEFINITION_IDS } from '../removedDefinitionIds.js'

describe('focus sets', () => {
  it('validates every confirmed id in FOCUS_SETS exists in DEFINITIONS with kind kpi, allows empty items, and verifies note fields (no confidence field)', () => {
    expect(validateFocusSets(FOCUS_SETS, DEFINITIONS, REMOVED_DEFINITION_IDS)).toEqual([])

    const performance = FOCUS_SETS.find((set) => set.id === 'performance-4-5')
    expect(
      performance?.items.map((item) => ({ rank: item.rank, label: item.label, ids: item.ids })),
    ).toEqual([
      { rank: 1, label: 'Available new', ids: ['vcp.avail-new'] },
      { rank: 2, label: 'Help rate', ids: ['vcp.close-rate'] },
      { rank: 3, label: 'Repurchase', ids: ['vcp.repurchase-rate'] },
      { rank: 4, label: 'ATP', ids: ['vcp.atp'] },
      { rank: 5, label: 'Capacity', ids: ['vcp.utilization'] },
    ])

    const care = FOCUS_SETS.find((set) => set.id === 'care-4-5')
    expect(care?.items).toHaveLength(5)
    for (const item of care?.items ?? []) {
      expect(item.ids).toEqual([])
    }

    for (const focusSet of FOCUS_SETS) {
      for (const item of focusSet.items) {
        expect(item.note.trim().length).toBeGreaterThan(0)
        expect('confidence' in item).toBe(false)
      }
    }
  })

  it('fails validation when a focus-set id is missing from the catalog or references a datapoint or rule', () => {
    const missingIdSet: FocusSet[] = [
      {
        id: 'performance-4-5',
        label: 'Performance 4-5',
        side: 'business',
        items: [{ rank: 1, label: 'Missing', ids: ['vcp.does-not-exist'], note: '' }],
      },
    ]
    const missingErrors = validateFocusSets(missingIdSet, DEFINITIONS, REMOVED_DEFINITION_IDS)
    expect(missingErrors).toHaveLength(1)
    expect(missingErrors[0]).toMatch(/missing definition vcp\.does-not-exist/)

    const datapointSet: FocusSet[] = [
      {
        id: 'performance-4-5',
        label: 'Performance 4-5',
        side: 'business',
        items: [{ rank: 1, label: 'Not a KPI', ids: ['datapoint.adjustment'], note: '' }],
      },
    ]
    const datapointErrors = validateFocusSets(datapointSet, DEFINITIONS, REMOVED_DEFINITION_IDS)
    expect(datapointErrors).toHaveLength(1)
    expect(datapointErrors[0]).toMatch(/kind "datapoint", expected "kpi"/)

    const ruleSet: FocusSet[] = [
      {
        id: 'performance-4-5',
        label: 'Performance 4-5',
        side: 'business',
        items: [{ rank: 1, label: 'Rule not KPI', ids: ['rule.countable-invoice'], note: '' }],
      },
    ]
    const ruleErrors = validateFocusSets(ruleSet, DEFINITIONS, REMOVED_DEFINITION_IDS)
    expect(ruleErrors).toHaveLength(1)
    expect(ruleErrors[0]).toMatch(/kind "rule", expected "kpi"/)

    const duplicateRankAndIdSet: FocusSet[] = [
      {
        id: 'performance-4-5',
        label: 'Performance 4-5',
        side: 'business',
        items: [
          { rank: 1, label: 'First', ids: ['vcp.atp', 'vcp.atp'], note: '' },
          { rank: 1, label: 'Dup rank', ids: [], note: '' },
        ],
      },
    ]
    const dupErrors = validateFocusSets(duplicateRankAndIdSet, DEFINITIONS, REMOVED_DEFINITION_IDS)
    expect(dupErrors).toHaveLength(2)
    expect(dupErrors.join('\n')).toMatch(/duplicate id vcp\.atp/)
    expect(dupErrors.join('\n')).toMatch(/duplicate rank 1/)
  })
})
