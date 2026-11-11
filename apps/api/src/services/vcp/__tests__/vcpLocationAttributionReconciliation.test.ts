import { describe, expect, it, vi } from 'vitest'
import { attributedLocationId, UNATTRIBUTED_LOCATION_ID } from '../vcpAttributedLocation'
import {
  computeAverageTransactionPriceActual,
  queryVcpPlannerAverageTransactionPriceActuals,
} from '../vcpPlannerAverageTransactionPriceActuals'
import {
  queryChannelPrimitivesByLocation,
  queryVcpPlannerNewPatientChannelActuals,
} from '../vcpPlannerNewPatientChannelActuals.js'
import { queryRevenueByLocationMonthly } from '../../metrics/revenueByLocationMonth'
import { queryVcpPlannerRevenueActuals, revenueActualFromCents } from '../vcpPlannerRevenueActuals'
import { queryUnitActualsByLocation, queryVcpPlannerUnitActuals } from '../vcpPlannerUnitActuals'
import { queryTnsCountsByLocation, queryVcpPlannerTnsActuals } from '../vcpPlannerTnsActuals.js'
import {
  computeVisitTimeAverage,
  queryVisitTimeByLocation,
  queryVcpPlannerVisitTimeActuals,
} from '../vcpPlannerVisitTimeActuals'
import {
  queryOpportunisticTestingCountsByLocation,
  queryVcpPlannerOpportunisticTestingActuals,
} from '../vcpPlannerOpportunisticTestingActuals.js'
import {
  queryTestAppointmentOutcomeCountsByLocation,
  queryVcpPlannerTestAppointmentOutcomeActuals,
} from '../vcpPlannerTestAppointmentOutcomeActuals.js'
import { trailingMonthWindow } from '../vcpTrailingWindow'

describe('attributedLocationId', () => {
  it('maps null/undefined/NaN to the unattributed sentinel', () => {
    expect(attributedLocationId(null)).toBe(UNATTRIBUTED_LOCATION_ID)
    expect(attributedLocationId(undefined)).toBe(UNATTRIBUTED_LOCATION_ID)
    expect(attributedLocationId(Number.NaN)).toBe(UNATTRIBUTED_LOCATION_ID)
    expect(attributedLocationId(0)).toBe(UNATTRIBUTED_LOCATION_ID)
  })

  it('preserves positive location ids', () => {
    expect(attributedLocationId(42)).toBe(42)
  })
})

describe('location-sum == practice-total reconciliation', () => {
  const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

  it('sums multi-location + unattributed revenue to the practice total', async () => {
    const invoiceQb = {
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockImplementation(() => {
        const call = invoiceQb.getRawMany.mock.calls.length
        if (call % 2 === 0) return Promise.resolve([])
        return Promise.resolve([
          {
            year: 2026,
            month: 5,
            locationId: 101,
            netCents: '10000',
            tpaNetCents: '0',
            units: '0',
            tpaUnits: '0',
          },
          {
            year: 2026,
            month: 5,
            locationId: 102,
            netCents: '20000',
            tpaNetCents: '0',
            units: '0',
            tpaUnits: '0',
          },
          {
            year: 2026,
            month: 5,
            locationId: 0,
            netCents: '5000',
            tpaNetCents: '0',
            units: '0',
            tpaUnits: '0',
          },
          {
            year: 2026,
            month: 4,
            locationId: 101,
            netCents: '7000',
            tpaNetCents: '0',
            units: '0',
            tpaUnits: '0',
          },
        ])
      }),
    }
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => invoiceQb }),
      query: vi.fn().mockResolvedValue([]),
    }

    const byLocation = (
      await queryRevenueByLocationMonthly(dataSource as never, {
        orgIds: [10],
        window,
      })
    ).rows
    const practice = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    const locationSum = byLocation.reduce((sum, row) => sum + row.revenueCents, 0)
    expect(locationSum).toBe(42000)
    expect(practice.revenueCents).toBe(locationSum)
    expect(practice.revenueActual).toBe(revenueActualFromCents(locationSum))
    expect(byLocation.some((row) => row.locationId === UNATTRIBUTED_LOCATION_ID)).toBe(true)
  })

  it('sums multi-location + unattributed units to the practice total', async () => {
    const lineQb = {
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockImplementation(() => {
        const call = lineQb.getRawMany.mock.calls.length
        if (call % 2 === 0) return Promise.resolve([])
        return Promise.resolve([
          {
            year: 2026,
            month: 5,
            locationId: 101,
            netCents: '0',
            tpaNetCents: '0',
            units: '10',
            tpaUnits: '2',
          },
          {
            year: 2026,
            month: 5,
            locationId: 102,
            netCents: '0',
            tpaNetCents: '0',
            units: '5',
            tpaUnits: '1',
          },
          {
            year: 2026,
            month: 5,
            locationId: 0,
            netCents: '0',
            tpaNetCents: '0',
            units: '3',
            tpaUnits: '0',
          },
        ])
      }),
    }
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => lineQb }),
      query: vi.fn().mockResolvedValue([]),
    }

    const byLocation = await queryUnitActualsByLocation(dataSource as never, {
      orgIds: [10],
      window,
    })
    const practice = await queryVcpPlannerUnitActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    const totalUnits = byLocation.reduce((sum, row) => sum + row.totalUnits, 0)
    const tpaUnits = byLocation.reduce((sum, row) => sum + row.tpaUnits, 0)
    expect(practice.totalUnitCountActual).toBe(Math.round(totalUnits))
    expect(practice.tpaUnitCountActual).toBe(Math.round(tpaUnits))
    expect(practice.totalUnitCountActual).toBe(18)
    expect(practice.tpaUnitCountActual).toBe(3)
  })

  it('pools ATP across locations so practice equals sum(cents)/sum(count)', async () => {
    const invoiceQb = {
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockResolvedValue([]),
    }
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => invoiceQb }),
      query: vi.fn().mockResolvedValue([
        { locationId: 101, haidQty: 1, netCents: 100000, dq: 1, managedCare: 0 },
        { locationId: 0, haidQty: 1, netCents: 250000, dq: 2, managedCare: 1 },
      ]),
    }

    const practice = await queryVcpPlannerAverageTransactionPriceActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(practice.averageTransactionPriceActual).toBe(
      computeAverageTransactionPriceActual(600000, 3),
    )
    expect(practice.averageTransactionPriceActual).toBe(2000)
    // Must not be average-of-averages: avg(1000, 2500) = 1750
    expect(practice.averageTransactionPriceActual).not.toBe(1750)
  })

  it('pools visit-time across multi-location + unattributed to the practice average', async () => {
    // Loc 101: 2 existing patients totaling 100 min
    // Loc 102: 1 existing patient totaling 80 min
    // Unattributed: 1 existing patient totaling 40 min
    // Pooled: 220 / 4 = 55
    // Average-of-averages would be avg(50, 80, 40) = 56.67 → 57
    const dataSource = {
      query: vi.fn().mockResolvedValue([
        {
          locationId: 101,
          existingMinutes: '100',
          existingPatients: '2',
          newHelpedMinutes: '200',
          newHelpedPatients: '2',
          newNotHelpedMinutes: '0',
          newNotHelpedPatients: '0',
          tpaHelpedMinutes: '90',
          tpaHelpedPatients: '1',
        },
        {
          locationId: 102,
          existingMinutes: '80',
          existingPatients: '1',
          newHelpedMinutes: '0',
          newHelpedPatients: '0',
          newNotHelpedMinutes: '30',
          newNotHelpedPatients: '1',
          tpaHelpedMinutes: '0',
          tpaHelpedPatients: '0',
        },
        {
          locationId: 0,
          existingMinutes: '40',
          existingPatients: '1',
          newHelpedMinutes: '50',
          newHelpedPatients: '1',
          newNotHelpedMinutes: '0',
          newNotHelpedPatients: '0',
          tpaHelpedMinutes: '110',
          tpaHelpedPatients: '1',
        },
      ]),
    }

    const byLocation = await queryVisitTimeByLocation(dataSource as never, {
      orgIds: [10],
      window,
    })
    const practice = await queryVcpPlannerVisitTimeActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    const existingMinutes = byLocation.reduce((sum, row) => sum + row.existingMinutes, 0)
    const existingPatients = byLocation.reduce((sum, row) => sum + row.existingPatients, 0)
    expect(existingMinutes).toBe(220)
    expect(existingPatients).toBe(4)
    expect(practice.minutesSpentExistingActual).toBe(
      computeVisitTimeAverage(existingMinutes, existingPatients),
    )
    expect(practice.minutesSpentExistingActual).toBe(55)
    expect(practice.minutesSpentExistingActual).not.toBe(57)

    expect(practice.minutesSpentNewHelpedActual).toBe(computeVisitTimeAverage(250, 3))
    expect(practice.minutesSpentNewNotHelpedActual).toBe(30)
    expect(practice.minutesSpentTpaHelpedActual).toBe(computeVisitTimeAverage(200, 2))
    expect(byLocation.some((row) => row.locationId === UNATTRIBUTED_LOCATION_ID)).toBe(true)
  })

  it('sums location-scoped revenue responses to the practice response', async () => {
    const invoiceQb = {
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockResolvedValue([
        {
          year: 2026,
          month: 5,
          locationId: 101,
          netCents: '10000',
          tpaNetCents: '0',
          units: '0',
          tpaUnits: '0',
        },
        {
          year: 2026,
          month: 5,
          locationId: 102,
          netCents: '20000',
          tpaNetCents: '0',
          units: '0',
          tpaUnits: '0',
        },
        {
          year: 2026,
          month: 5,
          locationId: 0,
          netCents: '5000',
          tpaNetCents: '0',
          units: '0',
          tpaUnits: '0',
        },
      ]),
    }
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => invoiceQb }),
      query: vi.fn().mockResolvedValue([]),
    }

    const practice = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
    })
    const loc101 = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [101],
    })
    const loc102 = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [102],
    })
    const unattributed = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [0],
    })

    expect(loc101.revenueCents + loc102.revenueCents + unattributed.revenueCents).toBe(
      practice.revenueCents,
    )
  })

  it('two-location operating-unit revenue equals member sum; unit + unattributed = practice', async () => {
    const invoiceQb = {
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockResolvedValue([
        {
          year: 2026,
          month: 5,
          locationId: 101,
          netCents: '10000',
          tpaNetCents: '0',
          units: '0',
          tpaUnits: '0',
        },
        {
          year: 2026,
          month: 5,
          locationId: 102,
          netCents: '20000',
          tpaNetCents: '0',
          units: '0',
          tpaUnits: '0',
        },
        {
          year: 2026,
          month: 5,
          locationId: 0,
          netCents: '5000',
          tpaNetCents: '0',
          units: '0',
          tpaUnits: '0',
        },
      ]),
    }
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => invoiceQb }),
      query: vi.fn().mockResolvedValue([]),
    }

    const practice = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
    })
    const unit = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [101, 102],
    })
    const loc101 = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [101],
    })
    const loc102 = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [102],
    })
    const unattributed = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [0],
    })

    expect(unit.revenueCents).toBe(loc101.revenueCents + loc102.revenueCents)
    expect(unit.revenueCents + unattributed.revenueCents).toBe(practice.revenueCents)
  })

  it('unassigned location residual: unit + unattributed ≠ practice until every site is assigned', async () => {
    const invoiceQb = {
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockResolvedValue([
        {
          year: 2026,
          month: 5,
          locationId: 101,
          netCents: '10000',
          tpaNetCents: '0',
          units: '0',
          tpaUnits: '0',
        },
        {
          year: 2026,
          month: 5,
          locationId: 102,
          netCents: '20000',
          tpaNetCents: '0',
          units: '0',
          tpaUnits: '0',
        },
        {
          year: 2026,
          month: 5,
          locationId: 103,
          netCents: '7000',
          tpaNetCents: '0',
          units: '0',
          tpaUnits: '0',
        },
        {
          year: 2026,
          month: 5,
          locationId: 0,
          netCents: '5000',
          tpaNetCents: '0',
          units: '0',
          tpaUnits: '0',
        },
      ]),
    }
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => invoiceQb }),
      query: vi.fn().mockResolvedValue([]),
    }

    const practice = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
    })
    const unit = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [101, 102],
    })
    const unassigned = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [103],
    })
    const unattributed = await queryVcpPlannerRevenueActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [0],
    })

    expect(unit.revenueCents + unattributed.revenueCents).not.toBe(practice.revenueCents)
    expect(unit.revenueCents + unassigned.revenueCents + unattributed.revenueCents).toBe(
      practice.revenueCents,
    )
  })

  it('two-location operating-unit units equal member sum; unit + unattributed = practice', async () => {
    const lineQb = {
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawMany: vi.fn().mockImplementation(() => {
        const call = lineQb.getRawMany.mock.calls.length
        if (call % 2 === 0) return Promise.resolve([])
        return Promise.resolve([
          {
            year: 2026,
            month: 5,
            locationId: 101,
            netCents: '0',
            tpaNetCents: '0',
            units: '10',
            tpaUnits: '2',
          },
          {
            year: 2026,
            month: 5,
            locationId: 102,
            netCents: '0',
            tpaNetCents: '0',
            units: '5',
            tpaUnits: '1',
          },
          {
            year: 2026,
            month: 5,
            locationId: 0,
            netCents: '0',
            tpaNetCents: '0',
            units: '3',
            tpaUnits: '0',
          },
        ])
      }),
    }
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => lineQb }),
      query: vi.fn().mockResolvedValue([]),
    }

    const practice = await queryVcpPlannerUnitActuals(dataSource as never, {
      orgIds: [10],
      window,
    })
    const unit = await queryVcpPlannerUnitActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [101, 102],
    })
    const loc101 = await queryVcpPlannerUnitActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [101],
    })
    const loc102 = await queryVcpPlannerUnitActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [102],
    })
    const unattributed = await queryVcpPlannerUnitActuals(dataSource as never, {
      orgIds: [10],
      window,
      locationIds: [0],
    })

    expect(unit.totalUnitCountActual).toBe(
      (loc101.totalUnitCountActual ?? 0) + (loc102.totalUnitCountActual ?? 0),
    )
    expect(unit.tpaUnitCountActual).toBe(
      (loc101.tpaUnitCountActual ?? 0) + (loc102.tpaUnitCountActual ?? 0),
    )
    expect((unit.totalUnitCountActual ?? 0) + (unattributed.totalUnitCountActual ?? 0)).toBe(
      practice.totalUnitCountActual,
    )
  })

  it('pools close-rate counts across locations (not average of site rates)', async () => {
    const locationRows = [
      {
        locationId: 101,
        newPatientTpaCount: '0',
        newPatientPrivateCount: '10',
        closedCount: '2',
      },
      {
        locationId: 102,
        newPatientTpaCount: '0',
        newPatientPrivateCount: '10',
        closedCount: '8',
      },
    ]
    const practiceRow = {
      newPatientTpaCount: '0',
      newPatientPrivateCount: '20',
      closedCount: '10',
    }
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('AS closedCount') && sql.includes('GROUP BY wnp.location_id')) {
          return locationRows
        }
        if (sql.includes('AS closedCount')) return [practiceRow]
        return []
      }),
    }

    const practice = await queryVcpPlannerNewPatientChannelActuals(dataSource as never, {
      orgIds: [10],
      window,
    })
    const byLoc = await queryChannelPrimitivesByLocation(dataSource as never, {
      orgIds: [10],
      window,
    })
    const sumNew = byLoc.reduce(
      (sum, row) => sum + row.newPatientTpaCount + row.newPatientPrivateCount,
      0,
    )
    const sumClosed = byLoc.reduce((sum, row) => sum + row.closedCount, 0)
    const practiceNew =
      (practice.newPatientTpaCountActual ?? 0) + (practice.newPatientPrivateCountActual ?? 0)
    expect(sumNew).toBe(practiceNew)
    expect(sumClosed).toBe(practice.closedCountActual)
    expect(sumClosed / sumNew).toBe(0.5)
  })

  it('sums location TNS counts to the practice total', async () => {
    const cohortMaterializedRepo = {
      find: vi.fn().mockResolvedValue([3, 4, 5].map((month) => ({ orgId: 10, year: 2026, month }))),
      findOne: vi.fn().mockResolvedValue({ computedAt: new Date('2026-06-04T00:00:00.000Z') }),
    }
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('GROUP BY') && sql.includes('location_id')) {
          return [
            { locationId: 101, tnsCount: '2' },
            { locationId: 102, tnsCount: '3' },
            { locationId: 0, tnsCount: '1' },
          ]
        }
        return [{ tnsCount: '6' }]
      }),
      getRepository: vi.fn(() => cohortMaterializedRepo),
    }

    const practice = await queryVcpPlannerTnsActuals(dataSource as never, {
      orgIds: [10],
      window,
    })
    const byLoc = await queryTnsCountsByLocation(dataSource as never, { orgIds: [10], window })
    expect(byLoc.reduce((s: number, r: { tnsCount: number }) => s + r.tnsCount, 0)).toBe(
      practice.patientTestedNotSoldCountActual,
    )
  })

  it('sums location test-appt outcome counts to the practice total', async () => {
    const dataSource = {
      query: vi.fn().mockResolvedValue([
        {
          locationId: 101,
          scheduledCount: '10',
          keptCount: '6',
          noShowCount: '2',
          canceledCount: '1',
        },
        {
          locationId: 102,
          scheduledCount: '8',
          keptCount: '5',
          noShowCount: '1',
          canceledCount: '1',
        },
        {
          locationId: 0,
          scheduledCount: '3',
          keptCount: '2',
          noShowCount: '0',
          canceledCount: '0',
        },
      ]),
    }

    const practice = await queryVcpPlannerTestAppointmentOutcomeActuals(dataSource as never, {
      orgIds: [10],
      window,
    })
    const byLoc = await queryTestAppointmentOutcomeCountsByLocation(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(byLoc.reduce((s, r) => s + r.scheduledCount, 0)).toBe(
      practice.testApptScheduledCountActual,
    )
    expect(byLoc.reduce((s, r) => s + r.keptCount, 0)).toBe(practice.testApptKeptCountActual)
    expect(byLoc.reduce((s, r) => s + r.noShowCount, 0)).toBe(practice.testApptNoShowCountActual)
    expect(byLoc.reduce((s, r) => s + r.canceledCount, 0)).toBe(
      practice.testApptCanceledCountActual,
    )
  })

  it('sums location opportunistic-testing counts to the practice total', async () => {
    const cohortMaterializedRepo = {
      find: vi.fn().mockResolvedValue([3, 4, 5].map((month) => ({ orgId: 10, year: 2026, month }))),
      findOne: vi.fn().mockResolvedValue({ computedAt: new Date('2026-06-04T00:00:00.000Z') }),
    }
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('GROUP BY wo.location_id')) {
          return [
            { locationId: 101, opportunisticCount: '4', opportunisticClosedCount: '2' },
            { locationId: 102, opportunisticCount: '5', opportunisticClosedCount: '1' },
            { locationId: 0, opportunisticCount: '2', opportunisticClosedCount: '0' },
          ]
        }
        return [{ opportunisticOppCount: '11', opportunisticOppClosedCount: '3' }]
      }),
      getRepository: vi.fn(() => cohortMaterializedRepo),
    }

    const practice = await queryVcpPlannerOpportunisticTestingActuals(dataSource as never, {
      orgIds: [10],
      window,
    })
    const byLoc = await queryOpportunisticTestingCountsByLocation(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(byLoc.reduce((s, r) => s + r.opportunisticCount, 0)).toBe(
      practice.opportunisticOppCountActual,
    )
    expect(byLoc.reduce((s, r) => s + r.opportunisticClosedCount, 0)).toBe(
      practice.opportunisticOppClosedCountActual,
    )
  })
})
