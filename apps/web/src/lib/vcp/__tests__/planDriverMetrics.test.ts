import {
  annualizeHaidMonthly,
  atpProvenanceOf,
  existingSeenProvenanceOf,
  rollupPlanDrivers,
  weightedRateAcrossUnits,
} from '@/lib/vcp/planDriverMetrics'
import type {
  ArchimedesInputs,
  VcpPlanDetailResponse,
  VcpPlanProjectResponse,
  VcpPlanSimResult,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'

function baseInputs(partial: Partial<ArchimedesInputs> = {}): ArchimedesInputs {
  return {
    availNew: 25,
    availableHours: 160,
    usedHours: 120,
    closeRate: 55,
    atp: 4800,
    repurchaseRate: 1.2,
    declineRate: 10,
    timeNewHelped: 180,
    timeNewNotHelped: 60,
    timeOnExisting: 45,
    activeDatabase: 1000,
    existingSeenRate: 1,
    declineIsAnnual: true,
    tpaEnabled: true,
    tpaNew: 12,
    tpaCloseRate: 80,
    tpaFitFee: 650,
    tpaAddlRevenue: 150,
    tpaTimeHelped: 120,
    ...partial,
  }
}

function sim(partial: Partial<VcpPlanSimResult> = {}): VcpPlanSimResult {
  return {
    series: [],
    cumRev: 0,
    monthlyNow: 10_000,
    annualNow: 120_000,
    finalMonthly: 11_000,
    finalAnnual: 132_000,
    finalDB: 1100,
    utilNow: 0.75,
    finalUtil: 0.8,
    wastedNow: 2,
    totalWasted: 20,
    wastedPrivNow: 1,
    wastedTpaNow: 1,
    haidPrivNow: 10,
    haidTpaNow: 5,
    haidPrivFinal: 12,
    haidTpaFinal: 6,
    revPerHourNow: 250,
    tpaRevShareNow: 0.25,
    availNewResolved: 20,
    tpaNewResolved: 8,
    usedHoursResolved: 120,
    ...partial,
  }
}

describe('annualizeHaidMonthly', () => {
  it('multiplies first/last monthly channel rates by 12', () => {
    expect(annualizeHaidMonthly(10, 5)).toEqual({ priv: 120, tpa: 60, total: 180 })
  })
})

describe('rollupPlanDrivers', () => {
  it('sums waste/HAID/demand and weights conversion rates by annualNow', () => {
    const plan: VcpPlanDetailResponse = {
      slug: 'p',
      name: 'P',
      status: 'draft',
      kind: 'calculator',
      startDate: null,
      endDate: null,
      projectionMonths: 36,
      publishedRevisionNumber: null,
      draftRevisionNumber: null,
      defaultModel: null,
      notes: null,
      groups: [],
      units: [
        {
          slug: 'a',
          label: 'A',
          groupSlug: null,
          targetOrgId: null,
          targetOrgSlug: null,
          targetOrgName: null,
          locationId: null,
          locationSlug: null,
          locationName: null,
          operatingUnitId: null,
          operatingUnitSlug: null,
          operatingUnitName: null,
          scopeKey: null,
          unattributed: false,
          model: { base: baseInputs({ closeRate: 40, atp: 4000 }) },
          sortOrder: 0,
          createdAt: '',
          updatedAt: '',
        },
        {
          slug: 'b',
          label: 'B',
          groupSlug: null,
          targetOrgId: null,
          targetOrgSlug: null,
          targetOrgName: null,
          locationId: null,
          locationSlug: null,
          locationName: null,
          operatingUnitId: null,
          operatingUnitSlug: null,
          operatingUnitName: null,
          scopeKey: null,
          unattributed: false,
          model: {
            base: baseInputs({ closeRate: 60, atp: 5000 }),
            activeScenarioId: 'goal',
            scenarios: [{ id: 'goal', name: 'Goal', color: '#000', vals: { closeRate: 70 } }],
          },
          sortOrder: 1,
          createdAt: '',
          updatedAt: '',
        },
      ],
      createdAt: '',
      updatedAt: '',
    }

    const projection: VcpPlanProjectResponse = {
      projectionMonths: 36,
      tornadoPct: 10,
      units: [
        {
          unitSlug: 'a',
          label: 'A',
          groupSlug: null,
          sim: sim({
            annualNow: 100_000,
            monthlyNow: 8_000,
            wastedNow: 3,
            haidPrivNow: 8,
            haidTpaNow: 2,
          }),
          baselineSim: sim(),
          topLevers: [],
        },
        {
          unitSlug: 'b',
          label: 'B',
          groupSlug: null,
          sim: sim({
            annualNow: 300_000,
            monthlyNow: 12_000,
            wastedNow: 1,
            haidPrivNow: 4,
            haidTpaNow: 1,
            haidPrivFinal: 9,
            haidTpaFinal: 3,
          }),
          baselineSim: sim(),
          topLevers: [],
        },
      ],
      groupSubtotals: [],
      planTotal: {
        cumRev: 0,
        monthlyNow: 0,
        annualNow: 0,
        finalMonthly: 0,
        finalAnnual: 0,
        unitCount: 2,
      },
      planBaseline: {
        cumRev: 0,
        monthlyNow: 0,
        annualNow: 0,
        finalMonthly: 0,
        finalAnnual: 0,
      },
      planTopLevers: [],
    }

    const drivers = rollupPlanDrivers(plan, projection)
    expect(drivers.wasteNow).toBe(4)
    expect(drivers.haidStartAnnual).toEqual({ priv: 144, tpa: 36, total: 180 })
    expect(drivers.haidEndAnnual.priv).toBe((12 + 9) * 12)
    expect(drivers.anyTpaEnabled).toBe(true)
    // Weighted close: (40*100k + 70*300k) / 400k = 62.5
    expect(drivers.planRates.closeRate).toBeCloseTo(62.5)
    expect(drivers.baselineRates.closeRate).toBeCloseTo((40 * 100_000 + 60 * 300_000) / 400_000)
    expect(drivers.availNewResolved).toBe(40)
    expect(drivers.tpaNewResolved).toBe(16)
  })
})

describe('weightedRateAcrossUnits', () => {
  it('returns null for an empty list', () => {
    expect(weightedRateAcrossUnits([])).toBeNull()
  })
})

function provenancePlan(
  units: Array<{ pulledKeys?: string[] | null; existingSeenRate?: number | null }>,
): VcpPlanDetailResponse {
  return {
    units: units.map((unit, index) => ({
      slug: `u${index}`,
      model: {
        pulledKeys: unit.pulledKeys,
        base: { existingSeenRate: unit.existingSeenRate ?? undefined },
      },
    })),
  } as VcpPlanDetailResponse
}

describe('driver provenance', () => {
  it('does not call a mix of measured and default prices fully measured', () => {
    expect(
      atpProvenanceOf(provenancePlan([{ pulledKeys: ['atp'] }, { pulledKeys: ['closeRate'] }])),
    ).toBe('mixed')
    expect(
      atpProvenanceOf(provenancePlan([{ pulledKeys: ['atp'] }, { pulledKeys: ['atp'] }])),
    ).toBe('pulled')
    expect(atpProvenanceOf(provenancePlan([{ pulledKeys: ['closeRate'] }]))).toBe('unavailable')
    expect(atpProvenanceOf(provenancePlan([{ pulledKeys: null }, { pulledKeys: ['atp'] }]))).toBe(
      'unknown',
    )
  })

  it('marks existing-seen rate unavailable only when every unit failed to solve it', () => {
    expect(
      existingSeenProvenanceOf(
        provenancePlan([{ pulledKeys: ['usedHours'], existingSeenRate: null }]),
      ),
    ).toBe('unavailable')
    expect(
      existingSeenProvenanceOf(
        provenancePlan([
          { pulledKeys: ['usedHours'], existingSeenRate: 1.2 },
          { pulledKeys: ['usedHours'], existingSeenRate: null },
        ]),
      ),
    ).toBe('mixed')
  })
})
