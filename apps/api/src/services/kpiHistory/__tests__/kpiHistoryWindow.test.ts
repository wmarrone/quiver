import type { DataSource } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { queryEarliestActivityByLocation } from '../../metrics/earliestActivityMonth'
import { resolveKpiHistoryWindow } from '../kpiHistoryWindow'

function source(impl: (sql: string) => unknown[]): DataSource {
  return { query: async (sql: string) => impl(sql) } as unknown as DataSource
}

const trailing = { year: 2026, month: 1 }
const to = { year: 2026, month: 6 }

describe('resolveKpiHistoryWindow', () => {
  it('does not widen when nothing is stale and every active location is filled', async () => {
    const window = await resolveKpiHistoryWindow(
      source((sql) => {
        if (sql.includes('computation_version')) return []
        if (sql.includes('FROM location')) return [{ id: 4 }]
        if (sql.includes('MIN(year')) return [{ locationId: 4, ymKey: 201901 }]
        if (sql.includes('MIN(ym)')) return [{ locationId: 4, ym: '2019-01' }]
        return []
      }),
      7,
      trailing,
      to,
    )
    expect(window).toEqual({ from: trailing, widened: false })
  })

  it('widens a zero-row location to its activity month and stays quiet once that month is stored', async () => {
    const first = await resolveKpiHistoryWindow(
      source((sql) => {
        if (sql.includes('computation_version')) return []
        if (sql.includes('FROM location')) return [{ id: 4 }]
        if (sql.includes('MIN(year')) return []
        if (sql.includes('MIN(ym)')) return [{ locationId: 4, ym: '2024-03' }]
        return []
      }),
      7,
      trailing,
      to,
    )
    expect(first.widened).toBe(true)
    expect(first.from).toEqual({ year: 2024, month: 3 })

    const second = await resolveKpiHistoryWindow(
      source((sql) => {
        if (sql.includes('computation_version')) return []
        if (sql.includes('FROM location')) return [{ id: 4 }]
        if (sql.includes('MIN(year')) return [{ locationId: 4, ymKey: 202403 }]
        if (sql.includes('MIN(ym)')) return [{ locationId: 4, ym: '2024-03' }]
        return []
      }),
      7,
      trailing,
      to,
    )
    expect(second).toEqual({ from: trailing, widened: false })
  })

  it('treats a newer stored version as stale and does not clamp it at 84 months', async () => {
    const window = await resolveKpiHistoryWindow(
      source((sql) => {
        if (sql.includes('computation_version')) return [{ year: 2010, month: 4 }]
        return []
      }),
      7,
      trailing,
      to,
    )
    expect(window.from).toEqual({ year: 2010, month: 4 })
    expect(window.widened).toBe(true)
  })

  it('widens a front gap back to the activity month', async () => {
    const window = await resolveKpiHistoryWindow(
      source((sql) => {
        if (sql.includes('computation_version')) return []
        if (sql.includes('FROM location')) return [{ id: 4 }]
        if (sql.includes('MIN(year')) return [{ locationId: 4, ymKey: 202506 }]
        if (sql.includes('MIN(ym)')) return [{ locationId: 4, ym: '2020-02' }]
        return []
      }),
      7,
      trailing,
      to,
    )
    expect(window.from.year).toBeLessThan(2025)
    expect(window.widened).toBe(true)
  })

  it('puts organization id on every invoice join', async () => {
    let sql = ''
    await queryEarliestActivityByLocation(
      {
        query: async (text: string) => {
          sql = text
          return []
        },
      } as unknown as DataSource,
      4,
    )
    expect(sql).toContain('invoice.org_id = line.org_id')
    expect(sql).toContain('AND invoice.org_id = ?')
  })
})
