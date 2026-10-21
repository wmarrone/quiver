import { describe, expect, it, vi } from 'vitest'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import { trailingMonthWindow } from '../vcpTrailingWindow.js'
import {
  computeVisitTimeAverage,
  queryVcpPlannerVisitTimeActuals,
} from '../vcpPlannerVisitTimeActuals.js'
import { NEW_PATIENT_WINDOW_DAYS } from '@quiver/definitions'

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
      existingPatientsSeenActual: null,
      minutesSpentNewHelpedActual: null,
      minutesSpentNewNotHelpedActual: null,
      minutesSpentTpaHelpedActual: null,
    })
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('pools per-location minutes/patients and rounds averages', async () => {
    // Loc 101: 1 existing patient @ 50 min, 1 new-helped @ 100 min
    // Loc 102: 1 existing patient @ 54.8 min, 1 new-helped @ 111.2 min
    // Pooled existing: (50+54.8)/2 = 52.4 → 52
    // Pooled new-helped: (100+111.2)/2 = 105.6 → 106
    const dataSource = {
      query: vi.fn().mockResolvedValue([
        {
          locationId: 101,
          existingMinutes: '50',
          existingPatients: '1',
          newHelpedMinutes: '100',
          newHelpedPatients: '1',
          newNotHelpedMinutes: '44.2',
          newNotHelpedPatients: '1',
          tpaHelpedMinutes: '210.4',
          tpaHelpedPatients: '1',
        },
        {
          locationId: 102,
          existingMinutes: '54.8',
          existingPatients: '1',
          newHelpedMinutes: '111.2',
          newHelpedPatients: '1',
          newNotHelpedMinutes: '0',
          newNotHelpedPatients: '0',
          tpaHelpedMinutes: '0',
          tpaHelpedPatients: '0',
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
      existingPatientsSeenActual: 2,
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
    expect(sql).toContain('last_seen_location')
    expect(sql).toContain('ROW_NUMBER()')
    expect(sql).toContain('GROUP BY pt.location_id')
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
      window.startDateInclusive,
      window.endDateExclusive,
      NEW_PATIENT_WINDOW_DAYS,
      NEW_PATIENT_WINDOW_DAYS,
      window.salesThroughDateExclusive,
      NEW_PATIENT_WINDOW_DAYS,
      window.salesThroughDateExclusive,
    ])
  })

  it('returns null for buckets with no qualifying patients', async () => {
    const dataSource = {
      query: vi.fn().mockResolvedValue([
        {
          locationId: 101,
          existingMinutes: '60',
          existingPatients: '1',
          newHelpedMinutes: '0',
          newHelpedPatients: '0',
          newNotHelpedMinutes: '0',
          newNotHelpedPatients: '0',
          tpaHelpedMinutes: '0',
          tpaHelpedPatients: '0',
        },
      ]),
    }
    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerVisitTimeActuals(dataSource as never, {
      orgIds: [10, 11],
      window,
    })

    expect(result.minutesSpentExistingActual).toBe(60)
    expect(result.existingPatientsSeenActual).toBe(1)
    expect(result.minutesSpentNewHelpedActual).toBeNull()
    expect(result.minutesSpentNewNotHelpedActual).toBeNull()
    expect(result.minutesSpentTpaHelpedActual).toBeNull()
  })

  it('does not average-of-averages across locations', async () => {
    // Loc A: 1 patient @ 30 min → avg 30
    // Loc B: 3 patients totaling 270 min → avg 90
    // Average-of-averages would be (30+90)/2 = 60
    // Pooled: 300/4 = 75
    const dataSource = {
      query: vi.fn().mockResolvedValue([
        {
          locationId: 1,
          existingMinutes: '30',
          existingPatients: '1',
          newHelpedMinutes: '0',
          newHelpedPatients: '0',
          newNotHelpedMinutes: '0',
          newNotHelpedPatients: '0',
          tpaHelpedMinutes: '0',
          tpaHelpedPatients: '0',
        },
        {
          locationId: 2,
          existingMinutes: '270',
          existingPatients: '3',
          newHelpedMinutes: '0',
          newHelpedPatients: '0',
          newNotHelpedMinutes: '0',
          newNotHelpedPatients: '0',
          tpaHelpedMinutes: '0',
          tpaHelpedPatients: '0',
        },
      ]),
    }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerVisitTimeActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result.minutesSpentExistingActual).toBe(computeVisitTimeAverage(300, 4))
    expect(result.minutesSpentExistingActual).toBe(75)
    expect(result.minutesSpentExistingActual).not.toBe(60)
  })
})
