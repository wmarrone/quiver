import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Location } from '../../../entities/Location'
import { readKpiHistory } from '../kpiHistoryReadService'
import type { KpiScopeHit } from '../kpiHistoryScopeService'

const getForecast = vi.hoisted(() =>
  vi.fn(async () => ({
    opportunityVisits: [],
    upcomingInvoiced: [],
    billingQueue: [],
  })),
)

vi.mock('../../financial/financialMonthToDateService', () => ({
  FinancialMonthToDateService: class {
    getForecast = getForecast
  },
}))

function source(): DataSource {
  return {
    getRepository: (entity: { name?: string }) => ({
      find: async () => (entity === Location || entity.name === 'Location' ? [{ id: 5 }] : []),
    }),
    query: async () => [],
  } as unknown as DataSource
}

function scope(): KpiScopeHit {
  return {
    ok: true,
    kind: 'organization',
    slug: 'hold',
    label: 'Hold',
    practiceIds: [1, 2],
    locationIds: null,
    includedPracticeCount: 2,
  }
}

describe('open-month forecast overlay', () => {
  beforeEach(() => {
    getForecast.mockClear()
  })

  it('asks once per practice, and only when the current month is included', async () => {
    await readKpiHistory(source(), scope(), {
      count: 1,
      includeCurrent: true,
      homeOrgId: 9,
      asOf: new Date('2026-11-08T18:00:00.000Z'),
    })
    expect(getForecast).toHaveBeenCalledTimes(2)
    expect(getForecast).toHaveBeenCalledWith(1, 'portfolio', { homeOrgId: 9, locationIds: [5, 0] })
    expect(getForecast).toHaveBeenCalledWith(2, 'portfolio', { homeOrgId: 9, locationIds: [5, 0] })

    getForecast.mockClear()
    await readKpiHistory(source(), scope(), {
      count: 1,
      end: { year: 2026, month: 10 },
      includeCurrent: false,
      homeOrgId: 9,
      asOf: new Date('2026-11-08T18:00:00.000Z'),
    })
    expect(getForecast).not.toHaveBeenCalled()
  })
})
