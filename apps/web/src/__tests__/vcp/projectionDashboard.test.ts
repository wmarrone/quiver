import {
  aggregatePlanCompareSeries,
  buildPlanSuggestedActions,
} from '@/components/vcp/VcpPlanProjectionDashboard'
import type {
  ArchimedesSimResult,
  VcpPlanDetailResponse,
  VcpPlanLeverOpportunity,
  VcpPlanProjectResponse,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'

function sim(
  partial: Partial<ArchimedesSimResult> & { series?: ArchimedesSimResult['series'] },
): ArchimedesSimResult {
  return {
    series: partial.series ?? [],
    cumRev: 0,
    monthlyNow: 0,
    annualNow: 0,
    finalMonthly: 0,
    finalAnnual: 0,
    finalDB: 0,
    utilNow: 0.8,
    finalUtil: 0.8,
    wastedNow: 0,
    totalWasted: 0,
    wastedPrivNow: 0,
    wastedTpaNow: 0,
    revPerHourNow: 200,
    tpaRevShareNow: 0,
    availNewResolved: 0,
    tpaNewResolved: 0,
    usedHoursResolved: 0,
    ...partial,
  }
}

function month(month: number, cumRev: number, revenue: number) {
  return {
    month,
    DB: 10,
    revenue,
    cumRev,
    revPriv: 0,
    revTpa: 0,
    newBuyers: 0,
    fitsTpa: 0,
    buyersPriv: 0,
    repurchasers: 0,
    wasted: 0,
    wastedPriv: 0,
    wastedTpa: 0,
    util: 0.5,
  }
}

const CLOSE_LEVER: VcpPlanLeverOpportunity = {
  key: 'closeRate',
  label: 'Close rate',
  impact: 80_000,
  adjusted: 16_000,
  diff: 5,
}

const HOURS_LEVER: VcpPlanLeverOpportunity = {
  key: 'availableHours',
  label: 'Available hours',
  impact: 50_000,
  adjusted: 25_000,
  diff: 2,
}

const PLAN: VcpPlanDetailResponse = {
  slug: 'plan_demo',
  name: 'Demo',
  status: 'draft',
  kind: 'calculator',
  startDate: null,
  endDate: null,
  projectionMonths: 36,
  defaultModel: null,
  notes: null,
  groups: [],
  units: [
    {
      slug: 'a',
      label: 'Alpha',
      groupSlug: null,
      targetOrgId: null,
      targetOrgSlug: null,
      targetOrgName: null,
      locationId: null,
      locationSlug: null,
      locationName: null,
      scopeKey: null,
      model: { base: {} as never },
      sortOrder: 0,
      createdAt: '',
      updatedAt: '',
    },
  ],
  createdAt: '',
  updatedAt: '',
}

describe('aggregatePlanCompareSeries', () => {
  it('rolls up Baseline and Plan cumulative and monthly series separately', () => {
    const projection: VcpPlanProjectResponse = {
      projectionMonths: 12,
      tornadoPct: 10,
      units: [
        {
          unitSlug: 'a',
          label: 'Alpha',
          groupSlug: null,
          baselineSim: sim({
            series: [month(1, 100, 100), month(2, 200, 100)],
          }),
          sim: sim({
            series: [month(1, 120, 120), month(2, 250, 130)],
          }),
          topLevers: [CLOSE_LEVER],
        },
      ],
      groupSubtotals: [],
      planTotal: {
        cumRev: 250,
        monthlyNow: 120,
        annualNow: 1440,
        finalMonthly: 130,
        finalAnnual: 1560,
        unitCount: 1,
      },
      planBaseline: {
        cumRev: 200,
        monthlyNow: 100,
        annualNow: 1200,
        finalMonthly: 100,
        finalAnnual: 1200,
      },
      planTopLevers: [CLOSE_LEVER],
    }

    expect(aggregatePlanCompareSeries(projection)).toEqual([
      {
        month: 1,
        baselineCum: 100,
        planCum: 120,
        baselineMonthly: 100,
        planMonthly: 120,
      },
      {
        month: 2,
        baselineCum: 200,
        planCum: 250,
        baselineMonthly: 100,
        planMonthly: 130,
      },
    ])
  })
})

describe('buildPlanSuggestedActions', () => {
  it('surfaces plan-wide and site-specific lever opportunities', () => {
    const projection: VcpPlanProjectResponse = {
      projectionMonths: 36,
      tornadoPct: 10,
      units: [
        {
          unitSlug: 'a',
          label: 'Alpha',
          groupSlug: null,
          baselineSim: sim({ cumRev: 200_000, finalAnnual: 100_000 }),
          sim: sim({ cumRev: 260_000, finalAnnual: 130_000, annualNow: 110_000 }),
          topLevers: [HOURS_LEVER, CLOSE_LEVER],
        },
      ],
      groupSubtotals: [],
      planTotal: {
        cumRev: 260_000,
        monthlyNow: 10_000,
        annualNow: 110_000,
        finalMonthly: 11_000,
        finalAnnual: 130_000,
        unitCount: 1,
      },
      planBaseline: {
        cumRev: 200_000,
        monthlyNow: 8_000,
        annualNow: 100_000,
        finalMonthly: 8_000,
        finalAnnual: 100_000,
      },
      planTopLevers: [HOURS_LEVER, CLOSE_LEVER],
    }

    const actions = buildPlanSuggestedActions(PLAN, projection)
    expect(actions.some((a) => a.id === 'vs-baseline')).toBe(false)
    expect(actions.some((a) => a.id === 'plan-lever-availableHours')).toBe(true)
    expect(actions.some((a) => a.id.startsWith('site-lever-a-'))).toBe(true)
    expect(actions.some((a) => a.id === 'status-draft')).toBe(false)
    expect(actions.some((a) => a.id === 'organize-groups')).toBe(false)
  })
})
