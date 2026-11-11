import { describe, expect, it } from 'vitest'
import {
  normalizeVcpPlanActiveScenarioId,
  type ArchimedesInputs,
  type VcpPlanUnitModel,
} from '@quiver/types'
import {
  accumulateGroupSubtotals,
  ancestorGroupSlugs,
  effectiveUnitInputs,
  modelAfterClientEdit,
  resolvePlanTornadoPct,
  rollupPlanTopLevers,
} from '../vcpPlanService'
import { DEFAULT_INPUTS } from '../../archimedes/defaults'

const baseInputs: ArchimedesInputs = { ...DEFAULT_INPUTS, atp: 4000 }

function model(partial: Partial<VcpPlanUnitModel> = {}): VcpPlanUnitModel {
  return {
    base: baseInputs,
    ...partial,
  }
}

describe('normalizeVcpPlanActiveScenarioId', () => {
  it('maps UI system tabs to null', () => {
    expect(normalizeVcpPlanActiveScenarioId(null)).toBeNull()
    expect(normalizeVcpPlanActiveScenarioId(undefined)).toBeNull()
    expect(normalizeVcpPlanActiveScenarioId('')).toBeNull()
    expect(normalizeVcpPlanActiveScenarioId('base')).toBeNull()
    expect(normalizeVcpPlanActiveScenarioId('max')).toBeNull()
    expect(normalizeVcpPlanActiveScenarioId('actuals')).toBeNull()
  })

  it('keeps real scenario ids', () => {
    expect(normalizeVcpPlanActiveScenarioId('scn_1')).toBe('scn_1')
  })
})

describe('effectiveUnitInputs', () => {
  it('uses base when activeScenarioId is null/max/actuals/missing scenario', () => {
    expect(effectiveUnitInputs(model({ activeScenarioId: null })).atp).toBe(4000)
    expect(effectiveUnitInputs(model({ activeScenarioId: 'max' })).atp).toBe(4000)
    expect(effectiveUnitInputs(model({ activeScenarioId: 'actuals' })).atp).toBe(4000)
    expect(
      effectiveUnitInputs(
        model({
          activeScenarioId: 'gone',
          scenarios: [{ id: 'other', name: 'O', color: '#000', vals: { atp: 1 } }],
        }),
      ).atp,
    ).toBe(4000)
  })

  it('merges the chosen scenario vals onto base', () => {
    const inputs = effectiveUnitInputs(
      model({
        activeScenarioId: 'goal',
        scenarios: [
          { id: 'goal', name: 'Goal', color: '#f00', vals: { atp: 5000, closeRate: 70 } },
        ],
      }),
    )
    expect(inputs.atp).toBe(5000)
    expect(inputs.closeRate).toBe(70)
    expect(inputs.availNew).toBe(baseInputs.availNew)
  })
})

describe('ancestorGroupSlugs', () => {
  it('walks parent chain inclusive', () => {
    const parentBySlug = new Map<string, string | null>([
      ['child', 'parent'],
      ['parent', 'root'],
      ['root', null],
    ])
    expect(ancestorGroupSlugs('child', parentBySlug)).toEqual(['child', 'parent', 'root'])
    expect(ancestorGroupSlugs(null, parentBySlug)).toEqual([])
  })

  it('breaks cycles', () => {
    const parentBySlug = new Map<string, string | null>([
      ['a', 'b'],
      ['b', 'a'],
    ])
    expect(ancestorGroupSlugs('a', parentBySlug)).toEqual(['a', 'b'])
  })
})

describe('accumulateGroupSubtotals', () => {
  it('rolls leaf units into parent group subtotals', () => {
    const subtotals = accumulateGroupSubtotals(
      [
        {
          groupSlug: 'west',
          cumRev: 100,
          monthlyNow: 10,
          annualNow: 120,
          finalMonthly: 20,
          finalAnnual: 240,
        },
        {
          groupSlug: 'east',
          cumRev: 50,
          monthlyNow: 5,
          annualNow: 60,
          finalMonthly: 10,
          finalAnnual: 120,
        },
      ],
      [
        { slug: 'north', name: 'Practice North', parentGroupSlug: null },
        { slug: 'west', name: 'West', parentGroupSlug: 'north' },
        { slug: 'east', name: 'East', parentGroupSlug: 'north' },
      ],
    )

    const bySlug = Object.fromEntries(subtotals.map((s) => [s.groupSlug, s]))
    expect(bySlug.west?.cumRev).toBe(100)
    expect(bySlug.west?.unitCount).toBe(1)
    expect(bySlug.east?.cumRev).toBe(50)
    expect(bySlug.north?.cumRev).toBe(150)
    expect(bySlug.north?.unitCount).toBe(2)
    expect(bySlug.north?.name).toBe('Practice North')
  })
})

describe('resolvePlanTornadoPct', () => {
  it('defaults to 10 when units disagree or omit', () => {
    expect(resolvePlanTornadoPct([])).toBe(10)
    expect(resolvePlanTornadoPct([undefined, undefined])).toBe(10)
    expect(resolvePlanTornadoPct([5, 10])).toBe(10)
  })

  it('uses the shared value when all units agree', () => {
    expect(resolvePlanTornadoPct([20, 20])).toBe(20)
  })
})

describe('modelAfterClientEdit', () => {
  it('restores stored pulledKeys when the resolved binding did not change', () => {
    const stored = model({ pulledKeys: ['atp'] })
    const next = modelAfterClientEdit(stored, model({ base: { ...baseInputs, atp: 1 } }), false)
    expect(next.pulledKeys).toEqual(['atp'])
    expect(next.base.atp).toBe(1)
  })

  it('clears pulledKeys on a rebind even when the patch sends no model', () => {
    const next = modelAfterClientEdit(model({ pulledKeys: ['atp', 'closeRate'] }), undefined, true)
    expect(next).not.toHaveProperty('pulledKeys')
  })
})

describe('rollupPlanTopLevers', () => {
  it('sums adjusted impact by lever and ranks', () => {
    const rolled = rollupPlanTopLevers([
      {
        topLevers: [
          { key: 'closeRate', label: 'Close rate', impact: 100, adjusted: 20, diff: 5 },
          { key: 'atp', label: 'ATP', impact: 40, adjusted: 20, diff: 2 },
        ],
      },
      {
        topLevers: [{ key: 'closeRate', label: 'Close rate', impact: 50, adjusted: 10, diff: 5 }],
      },
    ])
    expect(rolled[0]?.key).toBe('closeRate')
    expect(rolled[0]?.impact).toBe(150)
    expect(rolled[0]?.adjusted).toBe(30)
    expect(rolled.some((r) => r.key === 'atp')).toBe(true)
  })
})
