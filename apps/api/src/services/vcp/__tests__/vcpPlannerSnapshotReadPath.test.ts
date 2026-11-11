import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VcpPlannerActualsService } from '../vcpPlannerActualsService'
import type { VcpOrgRollupService } from '../vcpOrgRollupService'
import * as snapshotModule from '../vcpPlannerMetricSnapshot'
import * as revenueModule from '../vcpPlannerRevenueActuals'
import { emptyVcpPlannerFacts } from '@quiver/types'

/**
 * Snapshot-first wiring: a hit returns source=snapshot without running live
 * metric queries; a miss falls back with source=live and logs the miss reason.
 */
describe('VcpPlannerActualsService snapshot-first path', () => {
  const ORG_ID = 10
  const asOf = new Date('2026-06-04T00:00:00.000Z')
  const priorLazy = process.env.VCP_PLANNER_LAZY_MATERIALIZE

  let rollupService: { resolvePracticeOrgs: ReturnType<typeof vi.fn> }
  let getActualsFromSnapshot = vi.spyOn(snapshotModule, 'getActualsFromSnapshot')
  let queryRevenue = vi.spyOn(revenueModule, 'queryVcpPlannerRevenueActuals')
  let warn = vi.spyOn(console, 'warn')

  beforeEach(() => {
    process.env.VCP_PLANNER_LAZY_MATERIALIZE = 'false'
    rollupService = { resolvePracticeOrgs: vi.fn() }
    rollupService.resolvePracticeOrgs.mockResolvedValue({
      orgIds: [ORG_ID],
      orgSlugs: ['practice-a'],
    })
    getActualsFromSnapshot = vi.spyOn(snapshotModule, 'getActualsFromSnapshot')
    queryRevenue = vi.spyOn(revenueModule, 'queryVcpPlannerRevenueActuals')
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  afterEach(() => {
    getActualsFromSnapshot.mockRestore()
    queryRevenue.mockRestore()
    warn.mockRestore()
    if (priorLazy == null) {
      delete process.env.VCP_PLANNER_LAZY_MATERIALIZE
    } else {
      process.env.VCP_PLANNER_LAZY_MATERIALIZE = priorLazy
    }
  })

  it('returns source=snapshot and skips live metric queries on a hit', async () => {
    getActualsFromSnapshot.mockResolvedValue({
      ok: true,
      actuals: {
        horizon: 'T3',
        computedAt: asOf.toISOString(),
        periodStart: '2026-03-01',
        periodEnd: '2026-05-31',
        practiceOrgCount: 1,
        practiceOrgSlugs: ['practice-a'],
        revenueCents: 100,
        revenueActual: 1,
        revenueMonthlySeries: [],
        breakdowns: {
          atp: { price_concession: 0, write_off: 0, negotiated_rate: 0, other: 0 },
          privateAtp: { price_concession: 0, write_off: 0, negotiated_rate: 0, other: 0 },
          tpaFit: { price_concession: 0, write_off: 0, negotiated_rate: 0, other: 0 },
          tpaAddl: { price_concession: 0, write_off: 0, negotiated_rate: 0, other: 0 },
        },
        totalUnitCountActual: 0,
        tpaUnitCountActual: 0,
        tpaUnitPercentActual: null,
        averageTransactionPriceActual: null,
        privateAverageTransactionPriceActual: null,
        tpaFitFeeActual: null,
        tpaAddlRevenueActual: null,
        activeDatabaseCountActual: 0,
        activeDatabaseMonthlySeries: [],
        activeDatabaseDeclineRateActual: null,
        activeDatabaseDeclineMonthlySeries: [],
        hoursAvailableActual: 0,
        hoursAvailableMonthlySeries: [],
        usedProviderHoursActual: null,
        usedProviderHoursMonthlySeries: null,
        utilizationActual: null,
        revenuePerHourActual: null,
        patientOppScheduledCountActual: 0,
        patientOppScheduledMonthlySeries: [],
        patientOpportunityCountActual: 0,
        patientOpportunityMonthlySeries: [],
        patientOppCompletedRateActual: null,
        patientOppScheduledCompletedCountActual: null,
        testApptScheduledCountActual: null,
        testApptKeptCountActual: null,
        testApptNoShowCountActual: null,
        testApptNoShowRateActual: null,
        testApptCanceledCountActual: null,
        testApptCancelRateActual: null,
        opportunisticOppCountActual: null,
        opportunisticOppClosedCountActual: null,
        opportunisticCloseRateActual: null,
        opportunisticOppSharePercentActual: null,
        closeRateActual: null,
        newPatientTpaCountActual: 0,
        newPatientPrivateCountActual: 0,
        bookedTpaSoldPrivateCountActual: 0,
        bookedPrivateSoldTpaCountActual: 0,
        tpaCloseRateActual: null,
        newPatientChannelMonthlySeries: [],
        repurchaseRateActual: null,
        repurchasedCountActual: null,
        patientTestedNotSoldCountActual: 0,
        facts: emptyVcpPlannerFacts(),
        minutesSpentExistingActual: null,
        existingPatientsSeenActual: null,
        minutesSpentNewHelpedActual: null,
        minutesSpentNewNotHelpedActual: null,
        minutesSpentTpaHelpedActual: null,
      },
    })

    const service = new VcpPlannerActualsService(
      { getRepository: vi.fn() } as never,
      rollupService as unknown as VcpOrgRollupService,
    )
    const result = await service.getActuals(ORG_ID, 'T3', { asOf })

    expect(result.source).toBe('snapshot')
    expect(result.revenueCents).toBe(100)
    expect(queryRevenue).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  })

  it('falls back to live with source=live and logs the miss reason', async () => {
    getActualsFromSnapshot.mockResolvedValue({ ok: false, missReason: 'stale' })

    const emptyQb = {
      select: vi.fn().mockReturnThis(),
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      innerJoin: vi.fn().mockReturnThis(),
      leftJoin: vi.fn().mockReturnThis(),
      groupBy: vi.fn().mockReturnThis(),
      addGroupBy: vi.fn().mockReturnThis(),
      setParameter: vi.fn().mockReturnThis(),
      getRawOne: vi.fn().mockResolvedValue(null),
      getRawMany: vi.fn().mockResolvedValue([]),
    }
    const dataSource = {
      query: vi.fn().mockResolvedValue([]),
      getRepository: vi.fn(() => ({
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn().mockResolvedValue(null),
        createQueryBuilder: vi.fn(() => emptyQb),
        save: vi.fn(async (row: unknown) => row),
        create: vi.fn((row: unknown) => row),
        delete: vi.fn().mockResolvedValue(undefined),
      })),
    }

    const service = new VcpPlannerActualsService(
      dataSource as never,
      rollupService as unknown as VcpOrgRollupService,
    )
    const result = await service.getActuals(ORG_ID, 'T3', { asOf })

    expect(result.source).toBe('live')
    expect(queryRevenue).toHaveBeenCalled()
    expect(warn).toHaveBeenCalled()
    const warning = String(warn.mock.calls[0]?.[0] ?? '')
    expect(warning).toContain('snapshot miss')
    expect(warning).toContain('stale')
  })
})
