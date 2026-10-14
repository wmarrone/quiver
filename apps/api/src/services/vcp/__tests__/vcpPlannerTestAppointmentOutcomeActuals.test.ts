import { describe, expect, it, vi } from 'vitest'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import {
  HEARING_TEST_VISIT_STATUSES,
  SCHEDULED_HEARING_TEST_VISIT_STATUSES,
} from '../vcpHearingTestEvents'
import { trailingMonthWindow } from '../vcpTrailingWindow'
import {
  queryTestAppointmentOutcomeCountsByLocation,
  queryVcpPlannerTestAppointmentOutcomeActuals,
  SCHEDULED_WITH_CANCELED_HEARING_TEST_VISIT_STATUSES,
} from '../vcpPlannerTestAppointmentOutcomeActuals'

describe('queryVcpPlannerTestAppointmentOutcomeActuals', () => {
  it('returns nulls when orgIds is empty', async () => {
    const dataSource = { query: vi.fn() }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerTestAppointmentOutcomeActuals(dataSource as never, {
      orgIds: [],
      window,
    })

    expect(result).toEqual({
      testApptScheduledCountActual: null,
      testApptKeptCountActual: null,
      testApptNoShowCountActual: null,
      testApptCanceledCountActual: null,
    })
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('parses mocked location counts into practice actuals', async () => {
    const query = vi.fn().mockResolvedValue([
      {
        locationId: 1,
        scheduledCount: '10',
        keptCount: '6',
        noShowCount: '2',
        canceledCount: '1',
      },
      {
        locationId: null,
        scheduledCount: '4',
        keptCount: '2',
        noShowCount: '0',
        canceledCount: '1',
      },
    ])
    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerTestAppointmentOutcomeActuals({ query } as never, {
      orgIds: [10],
      window,
    })

    // scheduled (14) = kept (8) + noShow (2) + canceled (2) + pending (2)
    expect(result).toEqual({
      testApptScheduledCountActual: 14,
      testApptKeptCountActual: 8,
      testApptNoShowCountActual: 2,
      testApptCanceledCountActual: 2,
    })
    expect(
      (result.testApptKeptCountActual ?? 0) +
        (result.testApptNoShowCountActual ?? 0) +
        (result.testApptCanceledCountActual ?? 0),
    ).toBeLessThanOrEqual(result.testApptScheduledCountActual ?? 0)

    expect(query).toHaveBeenCalledTimes(1)
    const [sql, params] = query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('visit.visit_anchor_date')
    expect(sql).toContain('cdr_appointment_type')
    expect(sql).toContain('quiver_appointment_type_key IN (?)')
    expect(sql).toContain("visit.status = 'no_show'")
    expect(sql).toContain("visit.status = 'canceled'")
    expect(sql).toContain('COALESCE(visit.location_id, 0)')
    expect(params).toEqual([
      [...HEARING_TEST_VISIT_STATUSES],
      [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS],
      [10],
      [...SCHEDULED_WITH_CANCELED_HEARING_TEST_VISIT_STATUSES],
      window.startDateInclusive,
      window.endDateExclusive,
    ])
    expect(SCHEDULED_WITH_CANCELED_HEARING_TEST_VISIT_STATUSES).toEqual([
      ...SCHEDULED_HEARING_TEST_VISIT_STATUSES,
      'canceled',
    ])
  })

  it('scopes practice actuals to a single location when locationIds is set', async () => {
    const query = vi.fn().mockResolvedValue([
      {
        locationId: 1,
        scheduledCount: '10',
        keptCount: '6',
        noShowCount: '2',
        canceledCount: '1',
      },
      {
        locationId: 2,
        scheduledCount: '5',
        keptCount: '3',
        noShowCount: '1',
        canceledCount: '0',
      },
    ])
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryVcpPlannerTestAppointmentOutcomeActuals({ query } as never, {
      orgIds: [10],
      window,
      locationIds: [2],
    })

    expect(result).toEqual({
      testApptScheduledCountActual: 5,
      testApptKeptCountActual: 3,
      testApptNoShowCountActual: 1,
      testApptCanceledCountActual: 0,
    })
  })
})

describe('queryTestAppointmentOutcomeCountsByLocation', () => {
  it('returns empty array when orgIds is empty', async () => {
    const dataSource = { query: vi.fn() }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryTestAppointmentOutcomeCountsByLocation(dataSource as never, {
      orgIds: [],
      window,
    })

    expect(result).toEqual([])
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('maps null location to unattributed sentinel 0', async () => {
    const query = vi.fn().mockResolvedValue([
      {
        locationId: null,
        scheduledCount: '3',
        keptCount: '1',
        noShowCount: '1',
        canceledCount: '1',
      },
    ])
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    const result = await queryTestAppointmentOutcomeCountsByLocation({ query } as never, {
      orgIds: [10],
      window,
    })

    expect(result).toEqual([
      {
        locationId: 0,
        scheduledCount: 3,
        keptCount: 1,
        noShowCount: 1,
        canceledCount: 1,
      },
    ])
  })
})
