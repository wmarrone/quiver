import { describe, expect, it } from 'vitest'
import { DEFAULT_INPUTS } from '../../archimedes/defaults'
import { simulateArchimedes } from '../../archimedes/simulate'
import {
  outputsFromEnginePoint,
  rollupAssembledProject,
  stitchUnitSeries,
} from '../vcpPlanAssemble'
import { completedMonthKey } from '../completedMonthOutputs'
import type { VcpPlanSimResult } from '@quiver/types'
import { currentPlanMonth, planMonthsFromStart } from '@quiver/types'

function label(sim: ReturnType<typeof simulateArchimedes>, startYear = 2027, startMonth = 1) {
  const months = planMonthsFromStart({ year: startYear, month: startMonth }, sim.series.length)
  return {
    ...sim,
    series: sim.series.map((pt, i) => ({
      ...pt,
      year: months[i]!.year,
      monthOfYear: months[i]!.month,
      completed: false,
    })),
  } as VcpPlanSimResult
}

describe('vcpPlanAssemble', () => {
  it('keeps a holiday-month committed revenue below the engine and rolls it into the total', () => {
    const sim = label(simulateArchimedes({ ...DEFAULT_INPUTS, tpaEnabled: false }, 12))
    const june = sim.series.find((p) => p.monthOfYear === 6)!
    const committed = {
      ...outputsFromEnginePoint(june, 160),
      revenuePriv: Math.max(0, june.revPriv - 5000),
      revenueTpa: 0,
    }
    const stitched = stitchUnitSeries({
      unitSlug: 'north',
      sim,
      baselineSim: sim,
      authoredOutputs: { '2027-06': committed },
      hoursFallback: 160,
      excludeAfterEnd: false,
      asOf: new Date(Date.UTC(2027, 0, 15)),
    })
    const juneOut = stitched.sim.series.find((p) => p.monthOfYear === 6)!
    expect(juneOut.committed?.revenuePriv).toBe(committed.revenuePriv)
    expect(juneOut.engine?.revPriv).toBeCloseTo(june.revPriv, 5)
    expect(juneOut.revenue).toBe(committed.revenuePriv)
    const rolled = rollupAssembledProject({
      projectionMonths: 12,
      tornadoPct: 10,
      units: [
        {
          unitSlug: 'north',
          label: 'North',
          groupSlug: null,
          sim: stitched.sim,
          baselineSim: stitched.baselineSim,
          topLevers: [],
        },
      ],
      groups: [],
      planTopLevers: [],
    })
    expect(rolled.planTotal.cumRev).toBeLessThan(sim.cumRev)
  })

  it('copies completed-month actuals onto both plan and baseline until a target is edited', () => {
    const sim = label(simulateArchimedes(DEFAULT_INPUTS, 3), 2026, 1)
    const jan = { year: 2026, month: 1 }
    const actuals = {
      outputs: new Map([
        [
          completedMonthKey('u', jan),
          {
            revenuePriv: 111,
            revenueTpa: 0,
            unitsPriv: 2,
            unitsTpa: 0,
            newBuyersPriv: 2,
            newBuyersTpa: 0,
            hoursAvailable: 80,
          },
        ],
      ]),
      dbSeedByUnit: new Map<string, number>(),
      dbByUnitMonth: new Map(),
    }
    const stitched = stitchUnitSeries({
      unitSlug: 'u',
      sim,
      baselineSim: sim,
      actuals,
      hoursFallback: 160,
      excludeAfterEnd: false,
      asOf: new Date(Date.UTC(2026, 7, 1)),
    })
    const janPlan = stitched.sim.series[0]!
    const janBase = stitched.baselineSim.series[0]!
    expect(janPlan.committed?.revenuePriv).toBe(111)
    expect(janBase.committed?.revenuePriv).toBe(111)
    expect(janPlan.revenue).toBe(janBase.revenue)
  })

  it('drops months after endMonth from the assembled series', () => {
    const sim = label(simulateArchimedes(DEFAULT_INPUTS, 12))
    const stitched = stitchUnitSeries({
      unitSlug: 'u',
      sim,
      baselineSim: sim,
      endMonth: { year: 2027, month: 9 },
      hoursFallback: 160,
      excludeAfterEnd: true,
      asOf: new Date(Date.UTC(2027, 0, 15)),
    })
    expect(stitched.sim.series.some((p) => p.monthOfYear === 10 && p.year === 2027)).toBe(false)
    expect(stitched.sim.series.at(-1)).toMatchObject({ year: 2027, monthOfYear: 9 })
  })

  it('leaves Unattributed hours uncommitted (null, not 0)', () => {
    const sim = label(simulateArchimedes(DEFAULT_INPUTS, 3), 2026, 1)
    const jan = { year: 2026, month: 1 }
    const actuals = {
      outputs: new Map([
        [
          completedMonthKey('unattr', jan),
          {
            revenuePriv: 50,
            revenueTpa: 0,
            unitsPriv: 1,
            unitsTpa: 0,
            newBuyersPriv: 1,
            newBuyersTpa: 0,
            hoursAvailable: 0,
          },
        ],
      ]),
      dbSeedByUnit: new Map<string, number>(),
      dbByUnitMonth: new Map(),
    }
    const stitched = stitchUnitSeries({
      unitSlug: 'unattr',
      sim,
      baselineSim: sim,
      actuals,
      hoursFallback: null,
      excludeAfterEnd: false,
      asOf: new Date(Date.UTC(2026, 7, 1)),
    })
    expect(stitched.sim.series[0]!.committed?.hoursAvailable).toBeNull()
  })

  it('sums monthlyNow and finalMonthly across two units', () => {
    const now = currentPlanMonth()
    const point = (
      revenuePriv: number,
      year: number,
      month: number,
    ): VcpPlanSimResult['series'][number] =>
      ({
        month: 1,
        year,
        monthOfYear: month,
        completed: false,
        DB: 0,
        revenue: revenuePriv,
        cumRev: revenuePriv,
        revPriv: revenuePriv,
        revTpa: 0,
        newBuyers: 0,
        fitsTpa: 0,
        buyersPriv: 0,
        repurchasers: 0,
        haidPriv: 0,
        haidTpa: 0,
        wasted: 0,
        wastedPriv: 0,
        wastedTpa: 0,
        util: 0,
        committed: {
          revenuePriv,
          revenueTpa: 0,
          unitsPriv: 0,
          unitsTpa: 0,
          newBuyersPriv: 0,
          newBuyersTpa: 0,
          hoursAvailable: 0,
        },
      }) as VcpPlanSimResult['series'][number]
    const rolled = rollupAssembledProject({
      projectionMonths: 12,
      tornadoPct: 10,
      units: [
        {
          unitSlug: 'a',
          label: 'A',
          groupSlug: 'g',
          sim: {
            ...label(simulateArchimedes(DEFAULT_INPUTS, 1)),
            series: [
              point(100, now.year, now.month),
              point(40, now.year, now.month === 12 ? 1 : now.month + 1),
            ],
          },
          baselineSim: label(simulateArchimedes(DEFAULT_INPUTS, 1)),
          topLevers: [],
        },
        {
          unitSlug: 'b',
          label: 'B',
          groupSlug: 'g',
          sim: {
            ...label(simulateArchimedes(DEFAULT_INPUTS, 1)),
            series: [
              point(80, now.year, now.month),
              point(25, now.year, now.month === 12 ? 1 : now.month + 1),
            ],
          },
          baselineSim: label(simulateArchimedes(DEFAULT_INPUTS, 1)),
          topLevers: [],
        },
      ],
      groups: [
        {
          slug: 'g',
          name: 'Group',
          parentGroupSlug: null,
          sortOrder: 0,
          createdAt: '',
          updatedAt: '',
        },
      ],
      planTopLevers: [],
    })
    expect(rolled.planTotal.monthlyNow).toBe(180)
    expect(rolled.planTotal.finalMonthly).toBe(65)
    expect(rolled.groupSubtotals[0]!.finalMonthly).toBe(65)
  })
})
