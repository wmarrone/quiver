import type { DataSource } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { DEFINITION_VERSION } from '@quiver/definitions'
import { kpiHistoryResponse } from '@quiver/types'
import { KPI_HISTORY_COMPUTATION_VERSION } from '../kpiHistoryVersions'
import { readKpiHistory } from '../kpiHistoryReadService'
import { emptyMonthlyKpiPrimitives } from '../poolMonthlyKpiPrimitives'
import type { KpiScopeHit } from '../kpiHistoryScopeService'

const AS_OF = new Date('2026-11-08T18:00:00.000Z')

function row(
  year: number,
  month: number,
  primitives: ReturnType<typeof emptyMonthlyKpiPrimitives>,
) {
  return {
    orgId: 1,
    locationId: -1,
    year,
    month,
    primitives,
    computationVersion: KPI_HISTORY_COMPUTATION_VERSION,
    definitionVersion: DEFINITION_VERSION,
    computedAt: new Date('2026-10-31T00:00:00.000Z'),
  }
}

function source(rows: ReturnType<typeof row>[]): DataSource {
  return {
    getRepository: () => ({ find: async () => rows }),
    query: async () => [{ year: 2025, month: 10 }],
  } as unknown as DataSource
}

function scope(kind: KpiScopeHit['kind'], extra: Partial<KpiScopeHit> = {}): KpiScopeHit {
  return {
    ok: true,
    kind,
    slug: kind === 'grantedLocations' || kind === 'unattributed' ? null : 'north',
    label: kind,
    practiceIds: [1],
    locationIds: kind === 'grantedLocations' ? [5] : null,
    ...extra,
  }
}

describe('readKpiHistory year over year', () => {
  const current = emptyMonthlyKpiPrimitives()
  current.hours = 10
  current.closeClosedCount = 50
  current.closeNewPatientCount = 100
  const prior = emptyMonthlyKpiPrimitives()
  prior.hours = 0
  prior.closeClosedCount = 25
  prior.closeNewPatientCount = 100
  const rows = [row(2026, 10, current), row(2025, 10, prior)]

  async function yoy(count: number) {
    const body = await readKpiHistory(source(rows), scope('practice'), {
      count,
      end: { year: 2026, month: 10 },
      includeCurrent: false,
      homeOrgId: 1,
      asOf: AS_OF,
    })
    return body
  }

  it('uses the same comparison for a short window and an 84-month window', async () => {
    const short = await yoy(6)
    const long = await yoy(84)
    expect(short.scope.yoy['vcp.hours-available']).toEqual(long.scope.yoy['vcp.hours-available'])
    expect(short.scope.yoy['vcp.close-rate']).toEqual(long.scope.yoy['vcp.close-rate'])
    expect(short.scope.yoy['vcp.close-rate']).toEqual({ kind: 'percentagePoints', value: 25 })
    expect(short.scope.yoy['vcp.hours-available']).toEqual({
      kind: 'relativeChange',
      value: null,
      nullReason: 'no_data',
    })
    expect(short.scope.includedPracticeCount).toBeUndefined()
    expect(() => kpiHistoryResponse.parse({ ...short, patientName: 'nope' })).toThrow()
  })

  it('notes a sum of locations, a sum of practices, and nothing on a practice', async () => {
    const locations = await readKpiHistory(source(rows), scope('grantedLocations'), {
      count: 1,
      end: { year: 2026, month: 10 },
      includeCurrent: false,
      homeOrgId: 1,
      asOf: AS_OF,
    })
    expect(locations.scope.notes).toEqual({ 'vcp.active-database': 'sum_of_locations' })
    expect(locations.scope.includedPracticeCount).toBeUndefined()

    const organization = await readKpiHistory(
      source(rows),
      scope('organization', { includedPracticeCount: 2 }),
      {
        count: 1,
        end: { year: 2026, month: 10 },
        includeCurrent: false,
        homeOrgId: 1,
        asOf: AS_OF,
      },
    )
    expect(organization.scope.notes).toEqual({ 'vcp.active-database': 'sum_of_practices' })
    expect(organization.scope.includedPracticeCount).toBe(2)
    const oneId = await readKpiHistory(
      source(rows),
      scope('organization', { includedPracticeCount: 2 }),
      {
        count: 1,
        end: { year: 2026, month: 10 },
        includeCurrent: false,
        homeOrgId: 1,
        asOf: AS_OF,
        kpiIds: ['vcp.revenue-cents'],
      },
    )
    expect(oneId.scope.notes).toEqual({ 'vcp.active-database': 'sum_of_practices' })
    expect(oneId.scope.values['vcp.active-database']).toBeUndefined()
    const none = await readKpiHistory(
      source(rows),
      scope('organization', { includedPracticeCount: 2 }),
      {
        count: 1,
        end: { year: 2026, month: 10 },
        includeCurrent: false,
        homeOrgId: 1,
        asOf: AS_OF,
        kpiIds: [],
      },
    )
    expect(none.scope.notes).toBeUndefined()
    expect(none.scope.values).toEqual({})

    const practice = await readKpiHistory(source(rows), scope('practice'), {
      count: 1,
      end: { year: 2026, month: 10 },
      includeCurrent: false,
      homeOrgId: 1,
      asOf: AS_OF,
    })
    expect(practice.scope.notes).toBeUndefined()
    const unit = await readKpiHistory(source(rows), scope('operatingUnit', { locationIds: [5] }), {
      count: 1,
      end: { year: 2026, month: 10 },
      includeCurrent: false,
      homeOrgId: 1,
      asOf: AS_OF,
    })
    expect(unit.scope.notes).toEqual({ 'vcp.active-database': 'sum_of_locations' })
  })
})
