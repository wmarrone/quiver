import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  queryOpportunityCountsFromMembership,
  queryScheduledCompletedOpportunityMembershipForMonth,
  queryScheduledOpportunityCountsForWindow,
  queryScheduledOpportunityMembershipForMonth,
} from '../vcpPatientOpportunityQueries.js'
import { trailingMonthWindow } from '../vcpTrailingWindow.js'
import {
  patientIdsInRepurchaseCohortForEvents,
  patientIdsWithPriorHearingTest,
  queryScheduledCompletedHearingTestEventsForMonth,
  queryScheduledHearingTestEventsForMonth,
} from '../vcpHearingTestEvents.js'

vi.mock('../vcpHearingTestEvents.js', () => ({
  queryScheduledHearingTestEventsForMonth: vi.fn(),
  queryScheduledCompletedHearingTestEventsForMonth: vi.fn(),
  patientIdsWithPriorHearingTest: vi.fn(),
  patientIdsInRepurchaseCohortForEvents: vi.fn(),
}))

describe('queryScheduledOpportunityMembershipForMonth', () => {
  const dataSource = {} as never

  beforeEach(() => {
    vi.mocked(queryScheduledHearingTestEventsForMonth).mockReset()
    vi.mocked(queryScheduledCompletedHearingTestEventsForMonth).mockReset()
    vi.mocked(patientIdsWithPriorHearingTest).mockReset()
    vi.mocked(patientIdsInRepurchaseCohortForEvents).mockReset()
  })

  it('includes new patients scheduled for a first-ever hearing test', async () => {
    vi.mocked(queryScheduledHearingTestEventsForMonth).mockResolvedValue([
      {
        patientId: 1,
        scheduledAt: new Date('2026-03-10T12:00:00.000Z'),
        testDate: '2026-03-10',
        locationId: 101,
      },
    ])
    vi.mocked(patientIdsWithPriorHearingTest).mockResolvedValue(new Set())
    vi.mocked(patientIdsInRepurchaseCohortForEvents).mockResolvedValue(new Set())

    const result = await queryScheduledOpportunityMembershipForMonth(dataSource, [10], 2026, 2)

    expect(result.newPatientMembers).toEqual([
      { patientId: 1, testDate: '2026-03-10', locationId: 101 },
    ])
    expect(result.repurchaseMembers).toEqual([])
  })

  it('places repurchase-eligible returning patients in the repurchase cohort', async () => {
    vi.mocked(queryScheduledHearingTestEventsForMonth).mockResolvedValue([
      {
        patientId: 3,
        scheduledAt: new Date('2026-04-01T12:00:00.000Z'),
        testDate: '2026-04-01',
        locationId: 103,
      },
    ])
    vi.mocked(patientIdsWithPriorHearingTest).mockResolvedValue(new Set([3]))
    vi.mocked(patientIdsInRepurchaseCohortForEvents).mockResolvedValue(new Set([3]))

    const result = await queryScheduledOpportunityMembershipForMonth(dataSource, [10], 2026, 3)

    expect(result.newPatientMembers).toEqual([])
    expect(result.repurchaseMembers).toEqual([
      { patientId: 3, testDate: '2026-04-01', locationId: 103 },
    ])
  })

  it('keeps new and repurchase scheduled cohorts mutually exclusive', async () => {
    vi.mocked(queryScheduledHearingTestEventsForMonth).mockResolvedValue([
      {
        patientId: 1,
        scheduledAt: new Date('2026-03-05T12:00:00.000Z'),
        testDate: '2026-03-05',
        locationId: 101,
      },
      {
        patientId: 2,
        scheduledAt: new Date('2026-03-20T12:00:00.000Z'),
        testDate: '2026-03-20',
        locationId: 102,
      },
    ])
    vi.mocked(patientIdsWithPriorHearingTest).mockResolvedValue(new Set([2]))
    vi.mocked(patientIdsInRepurchaseCohortForEvents).mockResolvedValue(new Set([2]))

    const result = await queryScheduledOpportunityMembershipForMonth(dataSource, [10], 2026, 2)

    expect(result.newPatientMembers.map((member) => member.patientId)).toEqual([1])
    expect(result.repurchaseMembers.map((member) => member.patientId)).toEqual([2])
  })
})

describe('queryScheduledCompletedOpportunityMembershipForMonth', () => {
  const dataSource = {} as never

  beforeEach(() => {
    vi.mocked(queryScheduledCompletedHearingTestEventsForMonth).mockReset()
    vi.mocked(patientIdsWithPriorHearingTest).mockReset()
    vi.mocked(patientIdsInRepurchaseCohortForEvents).mockReset()
  })

  it('includes scheduled patients whose visit reached arrived, ready, or completed', async () => {
    vi.mocked(queryScheduledCompletedHearingTestEventsForMonth).mockResolvedValue([
      {
        patientId: 1,
        scheduledAt: new Date('2026-03-10T12:00:00.000Z'),
        testDate: '2026-03-10',
        locationId: 101,
      },
    ])
    vi.mocked(patientIdsWithPriorHearingTest).mockResolvedValue(new Set())
    vi.mocked(patientIdsInRepurchaseCohortForEvents).mockResolvedValue(new Set())

    const result = await queryScheduledCompletedOpportunityMembershipForMonth(
      dataSource,
      [10],
      2026,
      2,
    )

    expect(result.newPatientMembers).toEqual([
      { patientId: 1, testDate: '2026-03-10', locationId: 101 },
    ])
  })
})

describe('queryScheduledOpportunityCountsForWindow', () => {
  beforeEach(() => {
    vi.mocked(queryScheduledHearingTestEventsForMonth).mockReset()
    vi.mocked(queryScheduledCompletedHearingTestEventsForMonth).mockReset()
    vi.mocked(patientIdsWithPriorHearingTest).mockReset()
    vi.mocked(patientIdsInRepurchaseCohortForEvents).mockReset()
  })

  it('rolls up scheduled opportunity counts by month', async () => {
    vi.mocked(queryScheduledHearingTestEventsForMonth)
      .mockResolvedValueOnce([
        {
          patientId: 1,
          scheduledAt: new Date('2026-03-10T12:00:00.000Z'),
          testDate: '2026-03-10',
          locationId: 101,
        },
      ])
      .mockResolvedValueOnce([
        {
          patientId: 2,
          scheduledAt: new Date('2026-04-05T12:00:00.000Z'),
          testDate: '2026-04-05',
          locationId: 102,
        },
        {
          patientId: 3,
          scheduledAt: new Date('2026-04-15T12:00:00.000Z'),
          testDate: '2026-04-15',
          locationId: 103,
        },
      ])
      .mockResolvedValueOnce([])
    vi.mocked(queryScheduledCompletedHearingTestEventsForMonth)
      .mockResolvedValueOnce([
        {
          patientId: 1,
          scheduledAt: new Date('2026-03-10T12:00:00.000Z'),
          testDate: '2026-03-10',
          locationId: 101,
        },
      ])
      .mockResolvedValueOnce([
        {
          patientId: 2,
          scheduledAt: new Date('2026-04-05T12:00:00.000Z'),
          testDate: '2026-04-05',
          locationId: 102,
        },
      ])
      .mockResolvedValueOnce([])
    vi.mocked(patientIdsWithPriorHearingTest).mockResolvedValue(new Set())
    vi.mocked(patientIdsInRepurchaseCohortForEvents).mockResolvedValue(new Set())

    const result = await queryScheduledOpportunityCountsForWindow(
      {} as never,
      [10],
      trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z')),
    )

    expect(result.patientOppScheduledCount).toBe(3)
    expect(result.patientOppScheduledCompletedCount).toBe(2)
    expect(result.patientOppScheduledMonthlySeries).toHaveLength(3)
    expect(result.patientOppScheduledCompletedMonthlySeries).toHaveLength(3)
    expect(result.patientOppScheduledMonthlySeries[0]).toEqual({
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      count: 1,
    })
    expect(result.patientOppScheduledCompletedMonthlySeries[0]).toEqual({
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      count: 1,
    })
    expect(result.patientOppScheduledMonthlySeries[1]).toEqual({
      periodStart: '2026-04-01',
      periodEnd: '2026-04-30',
      count: 2,
    })
    expect(result.patientOppScheduledCompletedMonthlySeries[1]).toEqual({
      periodStart: '2026-04-01',
      periodEnd: '2026-04-30',
      count: 1,
    })
    expect(result.patientOppScheduledMonthlySeries[2]?.count).toBe(0)
    expect(result.patientOppScheduledCompletedMonthlySeries[2]?.count).toBe(0)
  })
})

describe('queryOpportunityCountsFromMembership', () => {
  it('rolls up distinct patient counts across both cohort types by month', async () => {
    const query = vi.fn().mockResolvedValue([
      { year: 2026, month: 3, count: '3' },
      { year: 2026, month: 4, count: '2' },
    ])
    const dataSource = { query } as never

    const result = await queryOpportunityCountsFromMembership(
      dataSource,
      [10, 11],
      trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z')),
    )

    expect(result.patientOpportunityCount).toBe(5)
    expect(result.patientOpportunityMonthlySeries).toHaveLength(3)
    expect(result.patientOpportunityMonthlySeries[0]).toEqual({
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      count: 3,
    })
    expect(result.patientOpportunityMonthlySeries[1]).toEqual({
      periodStart: '2026-04-01',
      periodEnd: '2026-04-30',
      count: 2,
    })
    expect(result.patientOpportunityMonthlySeries[2]?.count).toBe(0)
  })
})
