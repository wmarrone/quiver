import { sliceProjectView } from '@/lib/vcp/sliceProjectView'
import type { VcpPlanProjectResponse, VcpPlanSimResult } from '@quiver/types'
import { describe, expect, it } from 'vitest'

function sim(len: number): VcpPlanSimResult {
  return {
    series: Array.from({ length: len }, (_, i) => ({
      month: i + 1,
      year: 2027,
      monthOfYear: (i % 12) + 1,
      completed: false,
      DB: 0,
      revenue: 1,
      cumRev: i + 1,
      revPriv: 1,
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
      util: 0.5,
    })),
    cumRev: len,
    monthlyNow: 1,
    annualNow: 12,
    finalMonthly: 1,
    finalAnnual: 12,
    finalDB: 0,
    utilNow: 0.5,
    finalUtil: 0.5,
    wastedNow: 0,
    totalWasted: 0,
    wastedPrivNow: 0,
    wastedTpaNow: 0,
    haidPrivNow: 0,
    haidTpaNow: 0,
    haidPrivFinal: 0,
    haidTpaFinal: 0,
    revPerHourNow: 0,
    tpaRevShareNow: 0,
    availNewResolved: 0,
    tpaNewResolved: 0,
    usedHoursResolved: 0,
  }
}

describe('sliceProjectView', () => {
  it('shortens unit series to the view window without lengthening', () => {
    const projection: VcpPlanProjectResponse = {
      projectionMonths: 36,
      tornadoPct: 10,
      units: [
        {
          unitSlug: 'a',
          label: 'A',
          groupSlug: null,
          sim: sim(36),
          baselineSim: sim(36),
          topLevers: [],
        },
      ],
      groupSubtotals: [],
      planTotal: {
        cumRev: 36,
        monthlyNow: 1,
        annualNow: 12,
        finalMonthly: 1,
        finalAnnual: 12,
        unitCount: 1,
      },
      planBaseline: {
        cumRev: 36,
        monthlyNow: 1,
        annualNow: 12,
        finalMonthly: 1,
        finalAnnual: 12,
      },
      planTopLevers: [],
    }
    const sliced = sliceProjectView(projection, 12)
    expect(sliced.projectionMonths).toBe(12)
    expect(sliced.units[0]!.sim.series).toHaveLength(12)
    expect(sliceProjectView(projection, 60).projectionMonths).toBe(36)
  })
})
