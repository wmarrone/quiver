import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACTIVE_DATABASE_VISIT_STATUSES,
  queryActiveDatabaseCountForSnapshot,
  sqlActiveDatabaseLastSeenPatients,
} from '../vcpPlannerActiveDatabaseActuals'

describe('queryActiveDatabaseCountForSnapshot', () => {
  let query: ReturnType<typeof vi.fn>

  beforeEach(() => {
    query = vi.fn().mockResolvedValue([{ activeCount: '42' }])
  })

  it('counts last-seen patients in the lookback via location-aware SQL', async () => {
    const lookbackStart = new Date('2024-12-01T00:00:00.000Z')
    const lookbackEndExclusive = new Date('2026-06-01T00:00:00.000Z')
    const dataSource = { query }

    const count = await queryActiveDatabaseCountForSnapshot(dataSource as never, {
      orgIds: [10, 11],
      lookbackStart,
      lookbackEndExclusive,
    })

    expect(count).toBe(42)
    expect(query).toHaveBeenCalledTimes(1)
    const [sql, params] = query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('SELECT COUNT(*) AS activeCount')
    expect(sql).toContain(sqlActiveDatabaseLastSeenPatients().trim().slice(0, 40))
    expect(sql).toContain('ROW_NUMBER()')
    expect(sql).toContain('COALESCE(visit.location_id, 0)')
    for (const status of ACTIVE_DATABASE_VISIT_STATUSES) {
      expect(sql).toContain(`'${status}'`)
    }
    expect(params).toEqual([
      [10, 11],
      lookbackStart,
      lookbackEndExclusive,
      lookbackStart,
      lookbackEndExclusive,
    ])
  })
})
