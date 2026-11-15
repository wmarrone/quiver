import { beforeEach, describe, expect, it, vi } from 'vitest'

type DefinitionsModule = {
  kpiHistoryGroup: (id: string) => unknown
}

vi.mock('@quiver/definitions', async (importOriginal) => {
  const actual = (await importOriginal()) as DefinitionsModule & Record<string, unknown>
  return {
    ...actual,
    kpiHistoryGroup: (id: string) =>
      id === 'vcp.revenue-cents' ? undefined : actual.kpiHistoryGroup(id),
  }
})

import { kpiHistoryLegend } from '../kpiHistoryLegend'

describe('kpiHistoryLegend', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('skips a KPI when the group record is missing', () => {
    const legend = kpiHistoryLegend({
      months: ['2026-01'],
      scope: {
        kind: 'practice',
        nodeId: 'practice:north',
        slug: 'north',
        label: 'North',
        earliestMonth: null,
        values: { 'vcp.revenue-cents': [{ value: 1 }] },
        yoy: {},
      },
    })
    expect(legend).toEqual([])
  })
})
