import { describe, expect, it, vi } from 'vitest'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import { trailingMonthWindow } from '../vcpTrailingWindow.js'
import { queryVcpPlannerVisitTimeActuals } from '../vcpPlannerVisitTimeActuals.js'
import { NEW_PATIENT_TIME_ON_DAYS } from '../vcpVisitDuration.js'

describe('queryVcpPlannerVisitTimeActuals', () => {
  it('returns null actuals when orgIds is empty', async () => {
    const dataSource = { query: vi.fn() }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerVisitTimeActuals(dataSource as never, {
      orgIds: [],
      window,
    })

    expect(result).toEqual({
      minutesSpentExistingActual: null,
      minutesSpentNewHelpedActual: null,
      minutesSpentNewNotHelpedActual: null,
      minutesSpentTpaHelpedActual: null,
    })
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('rounds conditional visit-time averages from SQL', async () => {
    const dataSource = {
      query: vi.fn().mockResolvedValue([
        {
          minutesSpentExisting: '52.4',
          minutesSpentNewHelped: '105.6',
          minutesSpentNewNotHelped: '44.2',
          minutesSpentTpaHelped: '210.4',
        },
      ]),
    }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerVisitTimeActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual({
      minutesSpentExistingActual: 52,
      minutesSpentNewHelpedActual: 106,
      minutesSpentNewNotHelpedActual: 44,
      minutesSpentTpaHelpedActual: 210,
    })
    expect(dataSource.query).toHaveBeenCalledTimes(1)
    const [sql, params] = dataSource.query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('first_hearing_test')
    expect(sql).toContain('patient_helped')
    expect(sql).toContain('patient_tpa_helped')
    expect(sql).toContain('classified_visits')
    expect(sql).toContain('patient_totals')
    expect(sql).toContain('managed_care_plan IS NOT NULL')
    expect(sql).toContain('visit.org_id IN (?)')
    expect(sql).not.toMatch(/FROM hearing_test_events[\s\S]*WHERE org_id IN \(\?\)/)
    expect(sql).toContain('visit.scheduled_at')
    expect(sql).toContain('visit.scheduled_end_at')
    expect(sql).toContain('apt.default_duration_seconds')
    expect(sql).not.toMatch(/TIMESTAMPDIFF\(SECOND, visit\.started_at, visit\.ended_at\)/)

    const orgIds = [10]
    const keys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]
    // Exact placeholder order: union (orgIds, keys, orgIds), then window_visits org,
    // window bounds, and the three 90-day intervals (new window, helped, tpa helped).
    expect(params).toEqual([
      orgIds,
      keys,
      orgIds,
      orgIds,
      window.startInclusive,
      window.endExclusive,
      NEW_PATIENT_TIME_ON_DAYS,
      NEW_PATIENT_TIME_ON_DAYS,
      NEW_PATIENT_TIME_ON_DAYS,
    ])
  })

  it('returns null for buckets with no qualifying visits', async () => {
    const dataSource = {
      query: vi.fn().mockResolvedValue([
        {
          minutesSpentExisting: '60',
          minutesSpentNewHelped: null,
          minutesSpentNewNotHelped: null,
          minutesSpentTpaHelped: null,
        },
      ]),
    }
    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerVisitTimeActuals(dataSource as never, {
      orgIds: [10, 11],
      window,
    })

    expect(result.minutesSpentExistingActual).toBe(60)
    expect(result.minutesSpentNewHelpedActual).toBeNull()
    expect(result.minutesSpentNewNotHelpedActual).toBeNull()
    expect(result.minutesSpentTpaHelpedActual).toBeNull()
  })
})
