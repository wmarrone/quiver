import { beforeEach, describe, expect, it, vi } from 'vitest'
import { countableInvoiceSql } from '@quiver/definitions'
import { VcpPlannerActualsService } from '../vcpPlannerActualsService'
import type { VcpOrgRollupService } from '../vcpOrgRollupService'

describe('VcpPlannerActualsService', () => {
  let rollupService: { resolvePracticeOrgs: ReturnType<typeof vi.fn> }
  let invoiceQb: {
    select: ReturnType<typeof vi.fn>
    addSelect: ReturnType<typeof vi.fn>
    where: ReturnType<typeof vi.fn>
    andWhere: ReturnType<typeof vi.fn>
    groupBy: ReturnType<typeof vi.fn>
    addGroupBy: ReturnType<typeof vi.fn>
    getRawOne: ReturnType<typeof vi.fn>
    getRawMany: ReturnType<typeof vi.fn>
  }
  let lineQb: {
    innerJoin: ReturnType<typeof vi.fn>
    leftJoin: ReturnType<typeof vi.fn>
    select: ReturnType<typeof vi.fn>
    addSelect: ReturnType<typeof vi.fn>
    where: ReturnType<typeof vi.fn>
    andWhere: ReturnType<typeof vi.fn>
    groupBy: ReturnType<typeof vi.fn>
    addGroupBy: ReturnType<typeof vi.fn>
    getRawOne: ReturnType<typeof vi.fn>
    getRawMany: ReturnType<typeof vi.fn>
  }
  let visitQb: {
    select: ReturnType<typeof vi.fn>
    where: ReturnType<typeof vi.fn>
    andWhere: ReturnType<typeof vi.fn>
    getRawOne: ReturnType<typeof vi.fn>
  }
  let locationRepo: { find: ReturnType<typeof vi.fn> }
  let monthlyRepo: {
    find: ReturnType<typeof vi.fn>
    findOne: ReturnType<typeof vi.fn>
    save: ReturnType<typeof vi.fn>
    create: ReturnType<typeof vi.fn>
  }
  let assignmentRepo: { find: ReturnType<typeof vi.fn> }
  let cohortMaterializedRepo: {
    find: ReturnType<typeof vi.fn>
    findOne: ReturnType<typeof vi.fn>
    save: ReturnType<typeof vi.fn>
    create: ReturnType<typeof vi.fn>
  }
  let cohortMemberRepo: {
    delete: ReturnType<typeof vi.fn>
  }
  let queryMock: ReturnType<typeof vi.fn>
  let service: VcpPlannerActualsService

  beforeEach(() => {
    rollupService = { resolvePracticeOrgs: vi.fn() }
    invoiceQb = {
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawOne: vi.fn(),
      getRawMany: vi.fn().mockResolvedValue([]),
    }
    lineQb = {
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      getRawOne: vi.fn(),
      getRawMany: vi.fn().mockResolvedValue([]),
    }
    visitQb = {
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      getRawOne: vi.fn(),
    }
    locationRepo = { find: vi.fn().mockResolvedValue([]) }
    monthlyRepo = {
      find: vi.fn().mockResolvedValue([]),
      findOne: vi.fn().mockResolvedValue(null),
      save: vi.fn(async (row: unknown) => row),
      create: vi.fn((row: unknown) => row),
    }
    assignmentRepo = { find: vi.fn().mockResolvedValue([]) }
    cohortMaterializedRepo = {
      find: vi.fn().mockResolvedValue([]),
      findOne: vi.fn().mockResolvedValue({ computedAt: new Date('2026-06-04T00:00:00.000Z') }),
      save: vi.fn(async (row: unknown) => row),
      create: vi.fn((row: unknown) => row),
    }
    cohortMemberRepo = {
      delete: vi.fn().mockResolvedValue(undefined),
    }
    queryMock = vi.fn().mockImplementation((sql: string) => {
      // Set-based active-DB location/month series (also reused for decline
      // prior-active over the shifted prior-month window).
      if (typeof sql === 'string' && sql.includes('WITH snapshots')) {
        return Promise.resolve([
          { year: 2026, month: 1, locationId: 1, count: '200' },
          { year: 2026, month: 2, locationId: 1, count: '200' },
          { year: 2026, month: 3, locationId: 1, count: '200' },
          { year: 2026, month: 4, locationId: 1, count: '200' },
        ])
      }
      // Set-based decline fell-out per (month, location).
      if (typeof sql === 'string' && sql.includes('WITH transitions')) {
        return Promise.resolve([
          { year: 2026, month: 2, locationId: 1, fellOutCount: 10 },
          { year: 2026, month: 3, locationId: 1, fellOutCount: 10 },
          { year: 2026, month: 4, locationId: 1, fellOutCount: 10 },
        ])
      }
      if (typeof sql === 'string' && sql.includes('patient_totals')) {
        return Promise.resolve([
          {
            locationId: 1,
            existingMinutes: '50',
            existingPatients: '1',
            newHelpedMinutes: '105',
            newHelpedPatients: '1',
            newNotHelpedMinutes: '45',
            newNotHelpedPatients: '1',
            tpaHelpedMinutes: '210',
            tpaHelpedPatients: '1',
          },
        ])
      }
      if (
        typeof sql === 'string' &&
        sql.includes('SUM(') &&
        sql.includes('provider_ehr_user_id') &&
        !sql.includes('patient_totals')
      ) {
        return Promise.resolve([{ year: 2026, month: 5, locationId: 1, totalMinutes: '7200' }])
      }
      if (typeof sql === 'string' && sql.includes('AS activeCount')) {
        return Promise.resolve([{ activeCount: '200' }])
      }
      if (typeof sql === 'string' && sql.includes('AS fellOutCount')) {
        return Promise.resolve([{ fellOutCount: '10' }])
      }
      if (typeof sql === 'string' && sql.includes('newPatientTpaCount')) {
        return Promise.resolve([
          {
            newPatientTpaCount: '0',
            newPatientPrivateCount: '0',
            bookedTpaSoldPrivateCount: '0',
            bookedPrivateSoldTpaCount: '0',
          },
        ])
      }
      if (
        typeof sql === 'string' &&
        sql.includes('window_new_patients') &&
        sql.includes('AS privateCount')
      ) {
        return Promise.resolve([])
      }
      if (typeof sql === 'string' && sql.includes('window_new_patients')) {
        return Promise.resolve([{ newPatientCount: '0', closedCount: '0' }])
      }
      if (typeof sql === 'string' && sql.includes('window_repurchase_opps')) {
        return Promise.resolve([{ repurchaseOppCount: '0', repurchasedCount: '0' }])
      }
      if (typeof sql === 'string' && sql.includes('window_opps')) {
        return Promise.resolve([{ tnsCount: '0' }])
      }
      if (typeof sql === 'string' && sql.includes('AS scheduledCount')) {
        return Promise.resolve([
          {
            locationId: 1,
            scheduledCount: '5',
            keptCount: '3',
            noShowCount: '1',
            canceledCount: '0',
          },
        ])
      }
      if (
        typeof sql === 'string' &&
        (sql.includes('AS opportunisticCount') || sql.includes('AS opportunisticOppCount'))
      ) {
        return Promise.resolve([{ opportunisticOppCount: '0', opportunisticOppClosedCount: '0' }])
      }
      if (typeof sql === 'string' && sql.includes('AS haidQty')) {
        return Promise.resolve([
          { locationId: 1, haidQty: 1, netCents: 100000, dq: 1, managedCare: 1 },
          { locationId: 1, haidQty: 1, netCents: 250000, dq: 1, managedCare: 0 },
          { locationId: 1, haidQty: 1, netCents: 250000, dq: 1, managedCare: 0 },
        ])
      }
      return Promise.resolve([])
    })
    invoiceQb.getRawOne.mockResolvedValue({ totalCents: '0' })
    invoiceQb.addSelect.mockClear()
    invoiceQb.select.mockClear()
    const dataSource = {
      query: queryMock,
      transaction: vi.fn(async (fn: (manager: unknown) => Promise<unknown>) => fn({})),
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'CdrInvoice') {
          return { createQueryBuilder: () => invoiceQb }
        }
        if (entity.name === 'CdrLineItem') {
          return { createQueryBuilder: () => lineQb }
        }
        if (entity.name === 'CdrVisit') {
          return { createQueryBuilder: () => visitQb }
        }
        if (entity.name === 'Location') {
          return locationRepo
        }
        if (entity.name === 'RptLocationMonthlyHours') {
          return monthlyRepo
        }
        if (entity.name === 'RptProviderLocationAssignment') {
          return assignmentRepo
        }
        if (entity.name === 'RptOrgMonthlyCohortMaterialized') {
          return cohortMaterializedRepo
        }
        if (entity.name === 'RptOrgMonthlyCohortMember') {
          return cohortMemberRepo
        }
        if (entity.name === 'RptOrgPlannerMetricSnapshot') {
          return { find: vi.fn().mockResolvedValue([]), findOne: vi.fn().mockResolvedValue(null) }
        }
        throw new Error(`Unexpected entity ${entity.name}`)
      },
    }
    service = new VcpPlannerActualsService(
      dataSource as never,
      rollupService as unknown as VcpOrgRollupService,
    )
  })

  it('short-circuits empty locationIds without running live SQL', async () => {
    rollupService.resolvePracticeOrgs.mockResolvedValue({
      orgIds: [1],
      orgSlugs: ['practice'],
    })
    const result = await service.getActuals(1, 'T12', {
      asOf: new Date('2026-06-04T00:00:00.000Z'),
      locationIds: [],
      scopeKind: 'operating_unit',
      scopeSlug: 'empty',
    })
    expect(result.scope?.kind).toBe('operating_unit')
    expect(result.scope?.locationCount).toBe(0)
    expect(result.scope?.excludesUnattributed).toBe(true)
    expect(result.practiceOrgCount).toBe(1)
    expect(queryMock).not.toHaveBeenCalled()
    expect(invoiceQb.getRawMany).not.toHaveBeenCalled()
  })

  it('returns null actuals when no practice orgs are in rollup', async () => {
    rollupService.resolvePracticeOrgs.mockResolvedValue({ orgIds: [], orgSlugs: [] })
    const result = await service.getActuals(1, 'T12', new Date('2026-06-04T00:00:00.000Z'))
    expect(result.revenueActual).toBeNull()
    expect(result.revenueMonthlySeries).toBeNull()
    expect(result.totalUnitCountActual).toBeNull()
    expect(result.tpaUnitCountActual).toBeNull()
    expect(result.tpaUnitPercentActual).toBeNull()
    expect(result.averageTransactionPriceActual).toBeNull()
    expect(result.privateAverageTransactionPriceActual).toBeNull()
    expect(result.tpaFitFeeActual).toBeNull()
    expect(result.tpaAddlRevenueActual).toBeNull()
    expect(result.activeDatabaseCountActual).toBeNull()
    expect(result.activeDatabaseMonthlySeries).toBeNull()
    expect(result.activeDatabaseDeclineRateActual).toBeNull()
    expect(result.activeDatabaseDeclineMonthlySeries).toBeNull()
    expect(result.hoursAvailableActual).toBeNull()
    expect(result.hoursAvailableMonthlySeries).toBeNull()
    expect(result.usedProviderHoursActual).toBeNull()
    expect(result.usedProviderHoursMonthlySeries).toBeNull()
    expect(result.utilizationActual).toBeNull()
    expect(result.revenuePerHourActual).toBeNull()
    expect(result.patientOppScheduledCountActual).toBeNull()
    expect(result.patientOppScheduledMonthlySeries).toBeNull()
    expect(result.patientOpportunityCountActual).toBeNull()
    expect(result.patientOpportunityMonthlySeries).toBeNull()
    expect(result.patientOppCompletedRateActual).toBeNull()
    expect(result.closeRateActual).toBeNull()
    expect(result.newPatientTpaCountActual).toBeNull()
    expect(result.newPatientPrivateCountActual).toBeNull()
    expect(result.bookedTpaSoldPrivateCountActual).toBeNull()
    expect(result.bookedPrivateSoldTpaCountActual).toBeNull()
    expect(result.tpaCloseRateActual).toBeNull()
    expect(result.newPatientChannelMonthlySeries).toBeNull()
    expect(result.repurchaseRateActual).toBeNull()
    expect(result.patientTestedNotSoldCountActual).toBeNull()
    expect(result.minutesSpentExistingActual).toBeNull()
    expect(result.existingPatientsSeenActual).toBeNull()
    expect(result.minutesSpentNewHelpedActual).toBeNull()
    expect(result.minutesSpentNewNotHelpedActual).toBeNull()
    expect(result.minutesSpentTpaHelpedActual).toBeNull()
    expect(result.facts.newPatientCount).toBeNull()
    expect(result.practiceOrgCount).toBe(0)
    expect(invoiceQb.getRawOne).not.toHaveBeenCalled()
    expect(invoiceQb.getRawMany).not.toHaveBeenCalled()
    expect(lineQb.getRawOne).not.toHaveBeenCalled()
    expect(visitQb.getRawOne).not.toHaveBeenCalled()
  })

  it('sums revenue and unit metrics for qualifying invoices', async () => {
    rollupService.resolvePracticeOrgs.mockResolvedValue({
      orgIds: [10, 11],
      orgSlugs: ['practice-a', 'practice-b'],
    })
    // Mark all cohort months as already materialized so ensure skips writes.
    cohortMaterializedRepo.find.mockImplementation(async () => {
      const rows: Array<{ orgId: number; year: number; month: number }> = []
      for (const orgId of [10, 11]) {
        for (const month of [3, 4, 5]) {
          rows.push({ orgId, year: 2026, month })
        }
      }
      return rows
    })
    const aliases: string[] = []
    const clauses: string[] = []
    lineQb.addSelect.mockImplementation((_sql: unknown, alias?: string) => {
      if (alias) aliases.push(alias)
      return lineQb
    })
    lineQb.andWhere.mockImplementation((sql: unknown) => {
      if (typeof sql === 'string') clauses.push(sql)
      return lineQb
    })
    lineQb.getRawMany.mockImplementation(async () => {
      const isReturn = clauses.some((sql) => sql.includes('returned_at'))
      const isFee = aliases.includes('feeRole')
      aliases.length = 0
      clauses.length = 0
      if (isReturn) return []
      if (isFee) {
        return [
          {
            locationId: 1,
            lineId: 'fit-a',
            invoiceId: 'inv-1',
            preTaxCents: '65000',
            deliveredOn: '2026-04-15',
            feeRole: 'tpa_fitting_fee',
          },
          {
            locationId: 1,
            lineId: 'fit-b',
            invoiceId: 'inv-1',
            preTaxCents: '65000',
            deliveredOn: '2026-04-16',
            feeRole: 'tpa_fitting_fee',
          },
          {
            locationId: 1,
            lineId: 'add-a',
            invoiceId: 'inv-2',
            preTaxCents: '30000',
            deliveredOn: '2026-05-01',
            feeRole: 'tpa_addl',
          },
        ]
      }
      return [
        {
          year: 2026,
          month: 3,
          locationId: 1,
          netCents: '40000',
          tpaNetCents: '0',
          units: '0',
          tpaUnits: '0',
        },
        {
          year: 2026,
          month: 4,
          locationId: 1,
          netCents: '40000',
          tpaNetCents: '0',
          units: '0',
          tpaUnits: '0',
        },
        {
          year: 2026,
          month: 5,
          locationId: 1,
          netCents: '43450',
          tpaNetCents: '0',
          units: '100',
          tpaUnits: '25',
        },
      ]
    })
    locationRepo.find.mockResolvedValue([
      { id: 1, orgId: 10 },
      { id: 2, orgId: 11 },
    ])
    assignmentRepo.find.mockResolvedValue([
      {
        weeklyHours: '40.00',
        effectiveStart: '2026-01-01',
        effectiveEnd: null,
        deactivatedAt: null,
      },
    ])

    const result = await service.getActuals(1, 'T3', new Date('2026-06-04T00:00:00.000Z'))
    expect(result.revenueCents).toBe(123450)
    expect(result.revenueActual).toBe(1235)
    expect(result.revenueMonthlySeries).toHaveLength(3)
    expect(result.revenueMonthlySeries?.at(-1)?.revenue).toBe(435)
    expect(result.totalUnitCountActual).toBe(100)
    expect(result.tpaUnitCountActual).toBe(25)
    expect(result.tpaUnitPercentActual).toBe(25)
    expect(result.averageTransactionPriceActual).toBe(2000)
    expect(result.privateAverageTransactionPriceActual).toBe(2500)
    expect(result.tpaFitFeeActual).toBe(650)
    expect(result.tpaAddlRevenueActual).toBe(150)
    expect(result.activeDatabaseCountActual).toBe(200)
    expect(result.activeDatabaseMonthlySeries).toHaveLength(3)
    expect(result.activeDatabaseMonthlySeries?.at(-1)?.count).toBe(200)
    expect(result.activeDatabaseDeclineMonthlySeries).toHaveLength(3)
    expect(result.activeDatabaseDeclineMonthlySeries?.[0]?.fellOutCount).toBe(10)
    expect(result.activeDatabaseDeclineRateActual).toBe(5)
    expect(result.hoursAvailableMonthlySeries).toHaveLength(3)
    expect(result.hoursAvailableActual).toBeGreaterThan(0)
    expect(result.usedProviderHoursActual).toBe(120)
    expect(result.usedProviderHoursMonthlySeries).toHaveLength(3)
    expect(result.usedProviderHoursMonthlySeries?.at(-1)?.hours).toBe(120)
    expect(result.utilizationActual).toBe(Math.round((100 * 120) / result.hoursAvailableActual!))
    expect(result.revenuePerHourActual).toBe(Math.round(1235 / result.hoursAvailableActual!))
    expect(result.facts.newPatientCount).toBe(0)
    expect(result.facts.repurchaseOppCount).toBe(0)
    expect(result.facts.newPatientCohortMonthlySeries).toHaveLength(3)
    expect(result.patientOppScheduledCountActual).toBe(0)
    expect(result.patientOpportunityCountActual).toBe(0)
    expect(result.patientOppCompletedRateActual).toBeNull()
    expect(result.closeRateActual).toBeNull()
    expect(result.newPatientTpaCountActual).toBe(0)
    expect(result.newPatientPrivateCountActual).toBe(0)
    expect(result.bookedTpaSoldPrivateCountActual).toBe(0)
    expect(result.bookedPrivateSoldTpaCountActual).toBe(0)
    expect(result.tpaCloseRateActual).toBeNull()
    expect(result.newPatientChannelMonthlySeries).toHaveLength(3)
    expect(result.repurchaseRateActual).toBeNull()
    expect(result.patientTestedNotSoldCountActual).toBe(0)
    expect(result.minutesSpentExistingActual).toBe(50)
    expect(result.existingPatientsSeenActual).toBe(1)
    expect(result.minutesSpentNewHelpedActual).toBe(105)
    expect(result.minutesSpentNewNotHelpedActual).toBe(45)
    expect(result.minutesSpentTpaHelpedActual).toBe(210)
    expect(result.patientOppScheduledMonthlySeries).toHaveLength(3)
    expect(result.patientOpportunityMonthlySeries).toHaveLength(3)
    expect(result.practiceOrgCount).toBe(2)
    expect(visitQb.getRawOne).not.toHaveBeenCalled()
    expect(lineQb.getRawMany).toHaveBeenCalled()
    expect(result.periodStart).toBe('2026-03-01')
    expect(result.periodEnd).toBe('2026-05-31')
  })

  it('applies excluded invoice statuses to revenue and unit queries', async () => {
    rollupService.resolvePracticeOrgs.mockResolvedValue({
      orgIds: [10],
      orgSlugs: ['practice-a'],
    })
    cohortMaterializedRepo.find.mockImplementation(async () => {
      const rows: Array<{ orgId: number; year: number; month: number }> = []
      for (const month of [6, 7, 8, 9, 10, 11, 12]) {
        rows.push({ orgId: 10, year: 2025, month })
      }
      for (const month of [1, 2, 3, 4, 5]) {
        rows.push({ orgId: 10, year: 2026, month })
      }
      return rows
    })
    invoiceQb.getRawMany.mockResolvedValue([])
    lineQb.getRawMany.mockResolvedValue([])

    await service.getActuals(1, 'T12', new Date('2026-06-04T00:00:00.000Z'))

    expect(lineQb.getRawMany).toHaveBeenCalled()
    expect(lineQb.andWhere).toHaveBeenCalledWith(countableInvoiceSql('invoice'))
    expect(
      lineQb.addSelect.mock.calls.some((call) => String(call[0]).includes("type_code = 'HAID'")),
    ).toBe(true)
  })

  it('returns null tpa percent when total units are zero', async () => {
    rollupService.resolvePracticeOrgs.mockResolvedValue({
      orgIds: [10],
      orgSlugs: ['practice-a'],
    })
    cohortMaterializedRepo.find.mockImplementation(async () => {
      const rows: Array<{ orgId: number; year: number; month: number }> = []
      for (const month of [6, 7, 8, 9, 10, 11, 12]) {
        rows.push({ orgId: 10, year: 2025, month })
      }
      for (const month of [1, 2, 3, 4, 5]) {
        rows.push({ orgId: 10, year: 2026, month })
      }
      return rows
    })
    invoiceQb.getRawMany.mockResolvedValue([])
    lineQb.getRawMany.mockResolvedValue([])
    queryMock.mockResolvedValue([])

    const result = await service.getActuals(1, 'T12', new Date('2026-06-04T00:00:00.000Z'))
    expect(result.totalUnitCountActual).toBe(0)
    expect(result.tpaUnitCountActual).toBe(0)
    expect(result.tpaUnitPercentActual).toBeNull()
    expect(result.averageTransactionPriceActual).toBeNull()
  })
})
