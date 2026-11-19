import { describe, expect, it } from 'vitest'
import type { KpiHistoryResponse } from '@quiver/types'
import {
  KPI_HISTORY_ASSISTANT_MAX_CELLS,
  KPI_HISTORY_ASSISTANT_MAX_SCOPES_PER_PAGE,
  chooseKpiHistoryPrefix,
  countedKpiHistoryCells,
  kpiHistoryUnitCells,
  listKpiHistoryUnits,
} from '../kpiHistoryPage'

describe('kpi history pages', () => {
  it('counts a 13-month KPI unit as 14 cells and stops a short budget on that count', () => {
    const ids = ['vcp.revenue-cents', 'vcp.ha-units', 'vcp.decline-rate']
    const units = listKpiHistoryUnits(ids, 0)
    expect(units[0]).toEqual({ kind: 'kpi', scopeIndex: -1, kpiId: 'vcp.revenue-cents' })
    expect(units.slice(3).map((unit) => (unit.kind === 'adjustment' ? unit.section : ''))).toEqual([
      'revenue',
      'atp',
      'privateAtp',
      'tpaFit',
      'tpaAddl',
    ])
    expect(kpiHistoryUnitCells(units[0]!, 13)).toBe(14)
    expect(kpiHistoryUnitCells(units[3]!, 13)).toBe(4 * 13 + 1)
    const page = chooseKpiHistoryPrefix({
      units,
      offset: 0,
      cellBudget: 20,
      scopeCap: KPI_HISTORY_ASSISTANT_MAX_SCOPES_PER_PAGE,
      monthCount: 13,
    })
    expect(page).toHaveLength(1)
    expect(kpiHistoryUnitCells(page[0]!, 13)).toBe(14)
    const wider = chooseKpiHistoryPrefix({
      units,
      offset: 0,
      cellBudget: 30,
      scopeCap: KPI_HISTORY_ASSISTANT_MAX_SCOPES_PER_PAGE,
      monthCount: 13,
    })
    expect(wider).toHaveLength(2)
    expect(kpiHistoryUnitCells(wider[0]!, 13) + kpiHistoryUnitCells(wider[1]!, 13)).toBe(28)
  })

  it('keeps primary KPI and adjustment units on one scope and caps breakdown scopes', () => {
    const units = listKpiHistoryUnits(['vcp.revenue-cents'], 3)
    const page = chooseKpiHistoryPrefix({
      units,
      offset: 0,
      cellBudget: KPI_HISTORY_ASSISTANT_MAX_CELLS,
      scopeCap: 2,
      monthCount: 1,
    })
    const scopes = new Set(page.map((unit) => (unit.kind === 'adjustment' ? -1 : unit.scopeIndex)))
    expect(scopes.size).toBeLessThanOrEqual(2)
    expect(page.some((unit) => unit.kind === 'kpi' && unit.scopeIndex === 2)).toBe(false)
  })

  it('counts month cells, year-over-year, blank adjustments, and otherTypeCount', () => {
    const body: KpiHistoryResponse = {
      months: ['2026-01', '2026-02'],
      scope: {
        kind: 'practice',
        nodeId: 'practice:north',
        slug: 'north',
        label: 'North',
        earliestMonth: '2026-01',
        values: {
          'vcp.revenue-cents': [{ value: 1 }, { value: null, nullReason: 'no_data' }],
        },
        yoy: {
          'vcp.revenue-cents': { kind: 'relativeChange', value: null, nullReason: 'no_data' },
        },
      },
      adjustments: {
        revenue: [
          { price_concession: 1, write_off: 2, negotiated_rate: 3, other: 4 },
          { value: null, nullReason: 'no_data' },
        ],
        otherTypeCount: 2,
      },
    }
    expect(countedKpiHistoryCells(body)).toBe(2 + 1 + 4 + 1 + 1)
  })
})
