import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { KPI_HISTORY_GROUPS } from '@quiver/definitions'
import { kpiHistoryResponse } from '@quiver/types'
import { parseCents, parseCentsStrict, StrictCentsError } from '../../financial/financialCents'
import { EVALUATOR_KPI_KIND } from '../evaluateMonthlyKpiKinds'
import { emptyMonthlyKpiPrimitives, poolMonthlyKpiPrimitives } from '../poolMonthlyKpiPrimitives'
import { practiceSliceFromStored } from '../writeMonthlyKpiHistory'
import { loadKpiHistoryMembership, practiceGroupParentIds } from '../kpiHistoryScopeService'
import type { VcpOrgRollupService } from '../../vcp/vcpOrgRollupService'
import { evaluateMonthlyKpis } from '../evaluateMonthlyKpis'
import { overlayLiveQueue } from '../overlayLiveQueue'

describe('parseCentsStrict', () => {
  it('accepts a safe integer string and rejects anything else', () => {
    expect(parseCentsStrict('-12')).toBe(-12)
    expect(parseCents('nope')).toBe(0)
    expect(() => parseCentsStrict('12.5')).toThrow(StrictCentsError)
    expect(() => parseCentsStrict('9007199254740993')).toThrow(StrictCentsError)
  })
})

describe('poolMonthlyKpiPrimitives', () => {
  it('sums practice distinct counts only when every row carries one', () => {
    const left = emptyMonthlyKpiPrimitives()
    const right = emptyMonthlyKpiPrimitives()
    left.activeDatabase = 4
    left.activeDatabasePracticeDistinct = 3
    right.activeDatabase = 5
    right.activeDatabasePracticeDistinct = 2
    const pooled = poolMonthlyKpiPrimitives([left, right])
    expect(pooled.primitives.activeDatabase).toBe(9)
    expect(pooled.primitives.activeDatabasePracticeDistinct).toBe(5)
    expect(pooled.activeDatabaseComplete).toBe(true)

    delete right.activeDatabasePracticeDistinct
    const mixed = poolMonthlyKpiPrimitives([left, right])
    expect(mixed.activeDatabaseComplete).toBe(false)
  })
})

describe('practice group parents', () => {
  it('keeps a named parent and omits one the slice cleared', () => {
    expect(
      practiceGroupParentIds({
        orgIds: [2],
        parentByPracticeId: new Map<number, number | null>([[2, 9]]),
      }),
    ).toEqual([9])
    expect(
      practiceGroupParentIds({
        orgIds: [2],
        parentByPracticeId: new Map<number, number | null>([[2, null]]),
      }),
    ).toEqual([])
  })
})

describe('evaluateMonthlyKpis', () => {
  it('keeps its kind table in lockstep with the catalog groups', () => {
    expect(Object.keys(EVALUATOR_KPI_KIND).sort()).toEqual(
      KPI_HISTORY_GROUPS.map((group) => group.id).sort(),
    )
    for (const group of KPI_HISTORY_GROUPS) {
      expect(EVALUATOR_KPI_KIND[group.id]).toBe(group.poolingRule.kind)
    }
  })

  it('uses the practice distinct count for active database and keeps the location sum', () => {
    const left = emptyMonthlyKpiPrimitives()
    const right = emptyMonthlyKpiPrimitives()
    left.activeDatabase = 1
    left.activeDatabasePracticeDistinct = 1
    right.activeDatabase = 1
    right.activeDatabasePracticeDistinct = 1
    const slice = practiceSliceFromStored([left, right], 1)
    expect(slice.activeDatabase).toBe(2)
    expect(slice.activeDatabasePracticeDistinct).toBe(1)
    const cells = evaluateMonthlyKpis([slice], { year: 2026, month: 1, openMonth: false })
    expect(cells['vcp.active-database']?.value).toBe(1)
  })
  it('returns every catalog KPI and does not average existing-seen rate', () => {
    const row = emptyMonthlyKpiPrimitives()
    row.existingPatients = 10
    row.existingMinutes = 100
    row.usedMinutes = 600
    row.hours = 40
    const cells = evaluateMonthlyKpis([row], { year: 2026, month: 1, openMonth: false })
    expect(Object.keys(cells)).toHaveLength(58)
    expect(cells['vcp.opportunistic-close-rate']).toBeDefined()
    expect(cells['financial.upcoming-opportunity-visits']).toEqual({
      value: null,
      nullReason: 'live_queue_closed_month',
    })
    expect(cells['vcp.existing-seen-rate']?.value).not.toBe(0.5)
  })

  it('does not show a demo default when the month has no patient source', () => {
    const empty = evaluateMonthlyKpis([emptyMonthlyKpiPrimitives()], {
      year: 2026,
      month: 1,
      openMonth: false,
    })
    expect(empty['vcp.avail-new']).toEqual({ value: null, nullReason: 'no_data' })
    expect(empty['vcp.tpa-new']).toEqual({ value: null, nullReason: 'no_data' })

    const measured = emptyMonthlyKpiPrimitives()
    measured.activeDatabase = 10
    const cells = evaluateMonthlyKpis([measured], { year: 2026, month: 1, openMonth: false })
    expect(cells['vcp.avail-new']).toEqual({ value: 0 })
    expect(cells['vcp.tpa-new']).toEqual({ value: 0 })
  })

  it('maps a seeded month onto the four lever ids', () => {
    const row = emptyMonthlyKpiPrimitives()
    row.activeDatabase = 100
    row.existingPatients = 250
    row.channelNewPrivateCount = 8
    row.channelNewTpaCount = 3
    row.repurchasedCount = 12
    const cells = evaluateMonthlyKpis([row], { year: 2026, month: 9, openMonth: false })
    expect(cells['vcp.avail-new']).toEqual({ value: 8 })
    expect(cells['vcp.tpa-new']).toEqual({ value: 3 })
    expect(cells['vcp.repurchase-rate-monthly']).toEqual({ value: 12 })
    expect(cells['vcp.existing-seen-rate']).toEqual({ value: 30 })
  })
})

describe('kpiHistoryResponse', () => {
  it('rejects a null cell that does not say why', () => {
    const parsed = kpiHistoryResponse.safeParse({
      months: ['2026-01'],
      scope: {
        kind: 'practice',
        slug: 'north',
        label: 'North',
        earliestMonth: '2026-01',
        values: { 'vcp.hours-available': [{ value: null }] },
        yoy: {},
      },
    })
    expect(parsed.success).toBe(false)
  })
})

describe('overlayLiveQueue', () => {
  it('turns a bad cents string into no_data', () => {
    const cells = overlayLiveQueue({}, [
      {
        view: 'practice',
        asOf: '2026-01-15T00:00:00.000Z',
        opportunityVisits: [],
        billingQueue: [],
        upcomingInvoiced: [
          {
            locationSlug: 'a',
            locationName: 'A',
            unattributed: false,
            invoiceCount: 1,
            invoicedCents: 'nope',
          },
        ],
      },
    ])
    expect(cells['financial.upcoming-invoiced']).toEqual({ value: null, nullReason: 'no_data' })
  })
})

describe('loadKpiHistoryMembership', () => {
  it('forwards operatorGrant to the viewer tree', async () => {
    const financialTreeForViewer = vi.fn().mockResolvedValue({
      orgIds: [],
      orgSlugs: [],
      switchTargetIds: [],
      parentByPracticeId: new Map(),
      nodesByOrgId: new Map(),
      childIds: new Map(),
    })
    const rollup = { financialTreeForViewer } as unknown as VcpOrgRollupService
    const input = {
      homeOrgId: 1,
      effectiveOrgId: 4,
      effectiveOrgType: 2,
      hasPortfolio: false,
      nonclinicalScope: { kind: 'unrestricted' as const },
      rollup,
    }
    await loadKpiHistoryMembership({} as DataSource, { ...input, operatorGrant: true })
    await loadKpiHistoryMembership({} as DataSource, { ...input, operatorGrant: false })
    await loadKpiHistoryMembership({} as DataSource, input)
    expect(financialTreeForViewer).toHaveBeenNthCalledWith(1, 1, 4, { operatorGrant: true })
    expect(financialTreeForViewer).toHaveBeenNthCalledWith(2, 1, 4, { operatorGrant: false })
    expect(financialTreeForViewer).toHaveBeenNthCalledWith(3, 1, 4, { operatorGrant: false })
  })
})
