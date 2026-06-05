import type { DataSource } from 'typeorm'
import type { VcpActualsHorizon, VcpPlannerActualsResponse } from '@quiver/types'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { applyVcpPlannerInvoiceWindow } from './vcpPlannerInvoiceWindow'
import { queryVcpPlannerActiveDatabaseActuals } from './vcpPlannerActiveDatabaseActuals'
import { queryVcpPlannerActiveDatabaseDeclineActuals } from './vcpPlannerActiveDatabaseDeclineActuals'
import { queryVcpPlannerAverageTransactionPriceActuals } from './vcpPlannerAverageTransactionPriceActuals'
import { queryVcpPlannerHoursAvailableActuals } from './vcpPlannerHoursAvailableActuals'
import { computeRevenuePerHourActual } from './vcpPlannerRevenuePerHourActuals'
import { queryVcpPlannerUnitActuals } from './vcpPlannerUnitActuals'
import { trailingMonthWindow } from './vcpTrailingWindow'
import { VcpOrgRollupService } from './vcpOrgRollupService'

function emptyActualsResponse(
  horizon: VcpActualsHorizon,
  computedAt: string,
  window: ReturnType<typeof trailingMonthWindow>,
): VcpPlannerActualsResponse {
  return {
    horizon,
    computedAt,
    periodStart: window.periodStart,
    periodEnd: window.periodEnd,
    practiceOrgCount: 0,
    practiceOrgSlugs: [],
    revenueCents: 0,
    revenueActual: null,
    totalUnitCountActual: null,
    tpaUnitCountActual: null,
    tpaUnitPercentActual: null,
    averageTransactionPriceActual: null,
    activeDatabaseCountActual: null,
    activeDatabaseMonthlySeries: null,
    activeDatabaseDeclineRateActual: null,
    activeDatabaseDeclineMonthlySeries: null,
    hoursAvailableActual: null,
    hoursAvailableMonthlySeries: null,
    revenuePerHourActual: null,
  }
}

export class VcpPlannerActualsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly rollupService: VcpOrgRollupService,
  ) {}

  async getActuals(
    focusOrgId: number,
    horizon: VcpActualsHorizon,
    asOf: Date = new Date(),
  ): Promise<VcpPlannerActualsResponse> {
    const window = trailingMonthWindow(horizon, asOf)
    const rollup = await this.rollupService.resolvePracticeOrgs(focusOrgId)
    const computedAt = asOf.toISOString()

    if (rollup.orgIds.length === 0) {
      return emptyActualsResponse(horizon, computedAt, window)
    }

    const windowParams = { orgIds: rollup.orgIds, window }

    const raw = await applyVcpPlannerInvoiceWindow(
      this.dataSource
        .getRepository(CdrInvoice)
        .createQueryBuilder('invoice')
        .select('COALESCE(SUM(CAST(invoice.total_amount_cents AS SIGNED)), 0)', 'totalCents'),
      windowParams,
    ).getRawOne<{ totalCents: string | number | null }>()

    const unitActuals = await queryVcpPlannerUnitActuals(this.dataSource, windowParams)
    const [atpActuals, activeDatabaseActuals, declineActuals, hoursActuals] = await Promise.all([
      queryVcpPlannerAverageTransactionPriceActuals(this.dataSource, windowParams),
      queryVcpPlannerActiveDatabaseActuals(this.dataSource, windowParams),
      queryVcpPlannerActiveDatabaseDeclineActuals(this.dataSource, windowParams),
      queryVcpPlannerHoursAvailableActuals(this.dataSource, windowParams),
    ])

    const revenueCents = parseInt(String(raw?.totalCents ?? 0), 10) || 0
    const revenueActual = Math.round(revenueCents / 100)

    return {
      horizon,
      computedAt,
      periodStart: window.periodStart,
      periodEnd: window.periodEnd,
      practiceOrgCount: rollup.orgIds.length,
      practiceOrgSlugs: rollup.orgSlugs,
      revenueCents,
      revenueActual,
      totalUnitCountActual: unitActuals.totalUnitCountActual,
      tpaUnitCountActual: unitActuals.tpaUnitCountActual,
      tpaUnitPercentActual: unitActuals.tpaUnitPercentActual,
      averageTransactionPriceActual: atpActuals.averageTransactionPriceActual,
      activeDatabaseCountActual: activeDatabaseActuals.activeDatabaseCountActual,
      activeDatabaseMonthlySeries: activeDatabaseActuals.activeDatabaseMonthlySeries,
      activeDatabaseDeclineRateActual: declineActuals.activeDatabaseDeclineRateActual,
      activeDatabaseDeclineMonthlySeries: declineActuals.activeDatabaseDeclineMonthlySeries,
      hoursAvailableActual: hoursActuals.hoursAvailableActual,
      hoursAvailableMonthlySeries: hoursActuals.hoursAvailableMonthlySeries,
      revenuePerHourActual:
        hoursActuals.hoursAvailableActual == null
          ? null
          : computeRevenuePerHourActual(revenueActual, hoursActuals.hoursAvailableActual),
    }
  }
}

export function createVcpPlannerActualsService(dataSource: DataSource): VcpPlannerActualsService {
  return new VcpPlannerActualsService(dataSource, new VcpOrgRollupService(dataSource))
}
