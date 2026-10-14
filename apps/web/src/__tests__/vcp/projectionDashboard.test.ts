import {
  aggregatePlanCompareSeries,
  buildPlanSuggestedActions,
} from '@/components/vcp/VcpPlanProjectionDashboard'
import type {
  VcpPlanDetailResponse,
  VcpPlanLeverOpportunity,
  VcpPlanProjectResponse,
  VcpPlanSimResult,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'

function sim(
  partial: Partial<VcpPlanSimResult> & { series?: VcpPlanSimResult['series'] },
): VcpPlanSimResult {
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
    haidPrivNow: 0,
    haidTpaNow: 0,
    haidPrivFinal: 0,
    haidTpaFinal: 0,
    revPerHourNow: 200,
    tpaRevShareNow: 0,
    availNewResolved: 0,
    tpaNewResolved: 0,
    usedHoursResolved: 0,
    ...partial,
  }
}

function month(month: number, cumRev: number, revenue: number) {
  const monthOfYear = month >= 1 && month <= 12 ? month : 1
  return {
    month,
    year: 2027,
    monthOfYear,
    completed: false,
    DB: 10,
    revenue,
    cumRev,
    revPriv: 0,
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
  publishedRevisionNumber: null,
  draftRevisionNumber: null,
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
      operatingUnitId: null,
      operatingUnitSlug: null,
      operatingUnitName: null,
      scopeKey: null,
      unattributed: false,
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
  it('rolls up Baseline and Plan cumulative, monthly, and database series', () => {
    const projection: VcpPlanProjectResponse = {
      projectionMonths: 12,
      tornadoPct: 10,
      units: [
        {
          unitSlug: 'a',
          label: 'Alpha',
          groupSlug: null,
          baselineSim: sim({
            series: [
              { ...month(1, 100, 100), DB: 1000 },
              { ...month(2, 200, 100), DB: 980 },
            ],
          }),
          sim: sim({
            series: [
              { ...month(1, 120, 120), DB: 1000 },
              { ...month(2, 250, 130), DB: 1050 },
            ],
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
      expect.objectContaining({
        month: 1,
        label: 'Jan 2027',
        completed: false,
        baselineCum: 100,
        planCum: 120,
        baselineMonthly: 100,
        planMonthly: 120,
        baselineDB: 1000,
        planDB: 1000,
      }),
      expect.objectContaining({
        month: 2,
        label: 'Feb 2027',
        completed: false,
        baselineCum: 200,
        planCum: 250,
        baselineMonthly: 100,
        planMonthly: 130,
        baselineDB: 980,
        planDB: 1050,
      }),
    ])
  })

  it('labels from the plan calendar, not the first unit index, when a site has closed', () => {
    const projection: VcpPlanProjectResponse = {
      projectionMonths: 12,
      tornadoPct: 10,
      units: [
        {
          unitSlug: 'closed',
          label: 'Closed',
          groupSlug: null,
          baselineSim: sim({
            series: [{ ...month(1, 50, 50), year: 2027, monthOfYear: 1 }],
          }),
          sim: sim({
            series: [{ ...month(1, 60, 60), year: 2027, monthOfYear: 1 }],
          }),
          topLevers: [],
        },
        {
          unitSlug: 'open',
          label: 'Open',
          groupSlug: null,
          baselineSim: sim({
            series: [
              { ...month(1, 100, 100), year: 2027, monthOfYear: 1 },
              { ...month(2, 200, 100), year: 2027, monthOfYear: 2 },
            ],
          }),
          sim: sim({
            series: [
              { ...month(1, 120, 120), year: 2027, monthOfYear: 1 },
              { ...month(2, 250, 130), year: 2027, monthOfYear: 2 },
            ],
          }),
          topLevers: [],
        },
      ],
      groupSubtotals: [],
      planTotal: {
        cumRev: 310,
        monthlyNow: 180,
        annualNow: 2160,
        finalMonthly: 130,
        finalAnnual: 1560,
        unitCount: 2,
      },
      planBaseline: {
        cumRev: 250,
        monthlyNow: 150,
        annualNow: 1800,
        finalMonthly: 100,
        finalAnnual: 1200,
      },
      planTopLevers: [],
    }
    const rows = aggregatePlanCompareSeries(projection)
    expect(rows.map((r) => r.label)).toEqual(['Jan 2027', 'Feb 2027'])
    expect(rows[1]!.planMonthly).toBe(130)
    expect(rows.some((r) => r.label.startsWith('M'))).toBe(false)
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

    const unitPath = (unitSlug: string) => `/vcp/plans/${PLAN.slug}/units/${unitSlug}`
    const actions = buildPlanSuggestedActions(projection, unitPath)
    expect(actions.some((a) => a.id === 'vs-baseline')).toBe(false)
    expect(actions.some((a) => a.id === 'plan-lever-availableHours')).toBe(true)
    expect(actions.find((a) => a.id.startsWith('site-lever-a-'))?.href).toBe(
      '/vcp/plans/plan_demo/units/a',
    )
    const admin = buildPlanSuggestedActions(
      projection,
      (unitSlug) => `/admin/orgs/acme/vcp/plans/${PLAN.slug}/units/${unitSlug}`,
    )
    expect(admin.find((a) => a.id.startsWith('site-lever-a-'))?.href).toBe(
      '/admin/orgs/acme/vcp/plans/plan_demo/units/a',
    )
    expect(actions.some((a) => a.id === 'status-draft')).toBe(false)
    expect(actions.some((a) => a.id === 'organize-groups')).toBe(false)
  })

  it('flags shrinking sites from active database, not annual revenue', () => {
    const projection: VcpPlanProjectResponse = {
      projectionMonths: 36,
      tornadoPct: 10,
      units: [
        {
          unitSlug: 'a',
          label: 'Alpha',
          groupSlug: null,
          baselineSim: sim({ series: [month(0, 0, 0)], finalDB: 1000 }),
          // Revenue grows; DB shrinks — should still surface shrinking-sites.
          sim: sim({
            series: [month(0, 0, 0)],
            annualNow: 100_000,
            finalAnnual: 150_000,
            finalDB: 800,
            cumRev: 200_000,
          }),
          topLevers: [CLOSE_LEVER],
        },
      ],
      groupSubtotals: [],
      planTotal: {
        cumRev: 200_000,
        monthlyNow: 10_000,
        annualNow: 100_000,
        finalMonthly: 12_500,
        finalAnnual: 150_000,
        unitCount: 1,
      },
      planBaseline: {
        cumRev: 180_000,
        monthlyNow: 9_000,
        annualNow: 100_000,
        finalMonthly: 9_000,
        finalAnnual: 100_000,
      },
      planTopLevers: [],
    }

    // month() hardcodes DB: 10 — override series[0].DB for a clear decline.
    projection.units[0]!.sim.series = [
      {
        ...month(0, 0, 0),
        DB: 1000,
      },
    ]

    const actions = buildPlanSuggestedActions(
      projection,
      (unitSlug) => `/vcp/plans/${PLAN.slug}/units/${unitSlug}`,
    )
    const shrinking = actions.find((a) => a.id === 'shrinking-sites')
    expect(shrinking).toBeDefined()
    expect(shrinking?.title).toBe('Alpha is shrinking')
    expect(shrinking?.href).toBe('/vcp/plans/plan_demo/units/a')
  })
})
