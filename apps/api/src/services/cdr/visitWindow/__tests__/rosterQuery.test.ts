import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { CdrAppointmentType } from '../../../../entities/CdrAppointmentType'
import { CdrVisit } from '../../../../entities/CdrVisit'
import {
  ROSTER_LOOKBACK_CATCHUP_MS,
  ROSTER_LOOKBACK_NON_CATCHUP_MS,
  TIER1_BEFORE_MS,
  TIER2_BEFORE_MS,
} from '../constants'
import { loadVisitWindowRoster } from '../rosterQuery'

type CapturedQuery = {
  joins: Array<{ entity: unknown; alias: string; condition: string }>
  selects: string[]
  wheres: Array<{ sql: string; params?: Record<string, unknown> }>
}

function makeMockDataSource(rows: unknown[]): { ds: DataSource; captured: CapturedQuery } {
  const captured: CapturedQuery = { joins: [], selects: [], wheres: [] }
  const qb = {
    leftJoin: vi.fn((entity: unknown, alias: string, condition: string) => {
      captured.joins.push({ entity, alias, condition })
      return qb
    }),
    select: vi.fn((cols: string[]) => {
      captured.selects.push(...cols)
      return qb
    }),
    where: vi.fn((sql: string, params?: Record<string, unknown>) => {
      captured.wheres.push({ sql, params })
      return qb
    }),
    andWhere: vi.fn((sql: string, params?: Record<string, unknown>) => {
      captured.wheres.push({ sql, params })
      return qb
    }),
    getRawMany: vi.fn(async () => rows),
  }
  const getRepository = vi.fn((entity: unknown) => {
    expect(entity).toBe(CdrVisit)
    return { createQueryBuilder: vi.fn(() => qb) }
  })
  return { ds: { getRepository } as unknown as DataSource, captured }
}

describe('visitWindow/rosterQuery (QVR-247-AC15, AC17, AC24)', () => {
  it('returns an empty map without querying when orgIds is empty', async () => {
    const getRepository = vi.fn()
    const ds = { getRepository } as unknown as DataSource
    const result = await loadVisitWindowRoster(ds, [], new Date('2026-09-15T15:00:00.000Z'), false)
    expect(result.size).toBe(0)
    expect(getRepository).not.toHaveBeenCalled()
  })

  it('selects only non-PHI scheduling columns, excludes anchor fields & status filters, uses bound UTC dates, and keeps every status', async () => {
    const now = new Date('2026-09-15T15:00:00.000Z')
    const { ds, captured } = makeMockDataSource([
      {
        orgId: '10',
        scheduledAt: '2026-09-15T15:30:00.000Z',
        scheduledEndAt: '2026-09-15T16:15:00.000Z',
        status: 'scheduled',
        deactivatedAt: null,
        defaultDurationSeconds: '1800',
      },
      {
        orgId: 10,
        scheduledAt: new Date('2026-09-15T16:00:00.000Z'),
        scheduledEndAt: null,
        status: 'cancelled',
        deactivatedAt: null,
        defaultDurationSeconds: 2700,
      },
      {
        orgId: 20,
        scheduledAt: '2026-09-15T14:00:00.000Z',
        scheduledEndAt: null,
        status: 'no_show',
        deactivatedAt: null,
        defaultDurationSeconds: null,
      },
    ])

    const map = await loadVisitWindowRoster(ds, [10, 20], now, false)

    // Joins CdrAppointmentType only
    expect(captured.joins).toEqual([
      { entity: CdrAppointmentType, alias: 'at', condition: 'at.id = v.appointment_type_id' },
    ])

    // Strict non-PHI projection; zero patient or anchor columns
    expect(captured.selects).toEqual([
      'v.org_id AS orgId',
      'v.scheduled_at AS scheduledAt',
      'v.scheduled_end_at AS scheduledEndAt',
      'v.status AS status',
      'v.deactivated_at AS deactivatedAt',
      'at.default_duration_seconds AS defaultDurationSeconds',
    ])
    const allSql = [...captured.selects, ...captured.wheres.map((w) => w.sql)].join(' ')
    expect(allSql).not.toMatch(/patient/i)
    expect(allSql).not.toMatch(/visit_anchor/i)
    expect(allSql).not.toMatch(/\bNOW\s*\(/i)
    expect(allSql).not.toMatch(/name|notes|dob/i)

    // No status predicate; deactivated_at IS NULL and scheduled_at IS NOT NULL enforced
    expect(captured.wheres.map((w) => w.sql)).toEqual([
      'v.org_id IN (:...orgIds)',
      'v.deactivated_at IS NULL',
      'v.scheduled_at IS NOT NULL',
      'v.scheduled_at >= :windowStart',
      'v.scheduled_at <= :windowEnd',
    ])
    expect(captured.wheres[3]?.params?.windowStart).toEqual(
      new Date(now.getTime() - ROSTER_LOOKBACK_NON_CATCHUP_MS),
    )
    expect(captured.wheres[4]?.params?.windowEnd).toEqual(new Date(now.getTime() + TIER2_BEFORE_MS))

    // Every status (scheduled, cancelled, no_show) is preserved in the returned roster
    expect(map.get(10)).toHaveLength(2)
    expect(map.get(10)?.[0]?.defaultDurationSeconds).toBe(1800)
    expect(map.get(10)?.[1]?.defaultDurationSeconds).toBe(2700)
    expect(map.get(20)).toHaveLength(1)
    expect(map.get(20)?.[0]?.defaultDurationSeconds).toBeNull()
  })

  it('uses wider catch-up lookback (-60h) and Tier 1 lookahead (+36h) during catch-up window', async () => {
    const now = new Date('2026-09-15T11:00:00.000Z')
    const { ds, captured } = makeMockDataSource([])
    await loadVisitWindowRoster(ds, [1], now, true)
    expect(captured.wheres[3]?.params?.windowStart).toEqual(
      new Date(now.getTime() - ROSTER_LOOKBACK_CATCHUP_MS),
    )
    expect(captured.wheres[4]?.params?.windowEnd).toEqual(new Date(now.getTime() + TIER1_BEFORE_MS))
  })
})
