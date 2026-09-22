import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  queryCohortCountsFromMembership,
  queryPatientCohortMembershipForMonth,
} from '../vcpPatientCohortQueries.js'
import { trailingMonthWindow } from '../vcpTrailingWindow.js'
import {
  patientIdsInRepurchaseCohortForEvents,
  patientIdsWithPriorHearingTest,
  queryHearingTestEventsForMonth,
} from '../vcpHearingTestEvents.js'

vi.mock('../vcpHearingTestEvents.js', () => ({
  queryHearingTestEventsForMonth: vi.fn(),
  patientIdsWithPriorHearingTest: vi.fn(),
  patientIdsInRepurchaseCohortForEvents: vi.fn(),
}))

describe('queryPatientCohortMembershipForMonth', () => {
  const dataSource = {} as never

  beforeEach(() => {
    vi.mocked(queryHearingTestEventsForMonth).mockReset()
    vi.mocked(patientIdsWithPriorHearingTest).mockReset()
    vi.mocked(patientIdsInRepurchaseCohortForEvents).mockReset()
  })

  it('includes first-ever hearing tests as new patients', async () => {
    vi.mocked(queryHearingTestEventsForMonth).mockResolvedValue([
      {
        patientId: 1,
        testAt: new Date('2026-03-10T12:00:00.000Z'),
        testDate: '2026-03-10',
        locationId: 101,
      },
    ])
    vi.mocked(patientIdsWithPriorHearingTest).mockResolvedValue(new Set())
    vi.mocked(patientIdsInRepurchaseCohortForEvents).mockResolvedValue(new Set())

    const result = await queryPatientCohortMembershipForMonth(dataSource, [10], 2026, 2)

    expect(result.newPatientMembers).toEqual([
      { patientId: 1, testDate: '2026-03-10', locationId: 101 },
    ])
    expect(result.repurchaseMembers).toEqual([])
    expect(patientIdsInRepurchaseCohortForEvents).toHaveBeenCalledWith(dataSource, [10], [])
  })

  it('excludes patients with a prior hearing test from the new patient cohort', async () => {
    vi.mocked(queryHearingTestEventsForMonth).mockResolvedValue([
      {
        patientId: 2,
        testAt: new Date('2026-03-15T12:00:00.000Z'),
        testDate: '2026-03-15',
        locationId: 102,
      },
    ])
    vi.mocked(patientIdsWithPriorHearingTest).mockResolvedValue(new Set([2]))
    vi.mocked(patientIdsInRepurchaseCohortForEvents).mockResolvedValue(new Set())

    const result = await queryPatientCohortMembershipForMonth(dataSource, [10], 2026, 2)

    expect(result.newPatientMembers).toEqual([])
    expect(patientIdsInRepurchaseCohortForEvents).toHaveBeenCalledWith(
      dataSource,
      [10],
      [
        {
          patientId: 2,
          testAt: new Date('2026-03-15T12:00:00.000Z'),
          testDate: '2026-03-15',
          locationId: 102,
        },
      ],
    )
  })

  it('places repurchase-eligible prior-test patients only in the repurchase cohort', async () => {
    vi.mocked(queryHearingTestEventsForMonth).mockResolvedValue([
      {
        patientId: 3,
        testAt: new Date('2026-04-01T12:00:00.000Z'),
        testDate: '2026-04-01',
        locationId: 103,
      },
    ])
    vi.mocked(patientIdsWithPriorHearingTest).mockResolvedValue(new Set([3]))
    vi.mocked(patientIdsInRepurchaseCohortForEvents).mockResolvedValue(new Set([3]))

    const result = await queryPatientCohortMembershipForMonth(dataSource, [10], 2026, 3)

    expect(result.newPatientMembers).toEqual([])
    expect(result.repurchaseMembers).toEqual([
      { patientId: 3, testDate: '2026-04-01', locationId: 103 },
    ])
  })

  it('keeps new and repurchase cohorts mutually exclusive in the same month', async () => {
    vi.mocked(queryHearingTestEventsForMonth).mockResolvedValue([
      {
        patientId: 1,
        testAt: new Date('2026-03-05T12:00:00.000Z'),
        testDate: '2026-03-05',
        locationId: 101,
      },
      {
        patientId: 2,
        testAt: new Date('2026-03-20T12:00:00.000Z'),
        testDate: '2026-03-20',
        locationId: 102,
      },
    ])
    vi.mocked(patientIdsWithPriorHearingTest).mockResolvedValue(new Set([2]))
    vi.mocked(patientIdsInRepurchaseCohortForEvents).mockResolvedValue(new Set([2]))

    const result = await queryPatientCohortMembershipForMonth(dataSource, [10], 2026, 2)

    const newIds = new Set(result.newPatientMembers.map((member) => member.patientId))
    const repurchaseIds = new Set(result.repurchaseMembers.map((member) => member.patientId))
    expect(newIds.has(1)).toBe(true)
    expect(repurchaseIds.has(2)).toBe(true)
    for (const patientId of newIds) {
      expect(repurchaseIds.has(patientId)).toBe(false)
    }
  })
})

describe('queryCohortCountsFromMembership', () => {
  it('rolls up distinct patient counts by month and cohort type', async () => {
    const query = vi.fn().mockResolvedValue([
      { year: 2026, month: 3, cohortType: 'new_patient', count: '2' },
      { year: 2026, month: 3, cohortType: 'repurchase', count: '1' },
      { year: 2026, month: 4, cohortType: 'new_patient', count: '1' },
    ])
    const dataSource = { query } as never

    const result = await queryCohortCountsFromMembership(
      dataSource,
      [10, 11],
      trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z')),
    )

    expect(result.newPatientCount).toBe(3)
    expect(result.repurchaseOppCount).toBe(1)
    expect(result.newPatientCohortMonthlySeries).toHaveLength(3)
    expect(result.newPatientCohortMonthlySeries[0]).toEqual({
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      count: 2,
    })
    expect(result.newPatientCohortMonthlySeries[1]).toEqual({
      periodStart: '2026-04-01',
      periodEnd: '2026-04-30',
      count: 1,
    })
    expect(result.newPatientCohortMonthlySeries[2]).toEqual({
      periodStart: '2026-05-01',
      periodEnd: '2026-05-31',
      count: 0,
    })
    expect(result.repurchaseCohortMonthlySeries[0]?.count).toBe(1)
    expect(result.repurchaseCohortMonthlySeries[1]?.count).toBe(0)
    expect(result.repurchaseCohortMonthlySeries[2]?.count).toBe(0)
  })
})
