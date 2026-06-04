import type { DataSource } from 'typeorm'
import type { VcpActualsHorizon, VcpPlannerActualsResponse } from '@quiver/types'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { trailingMonthWindow } from './vcpTrailingWindow'
import { VcpOrgRollupService } from './vcpOrgRollupService'

const EXCLUDED_INVOICE_STATUSES = ['draft', 'canceled'] as const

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
      return {
        horizon,
        computedAt,
        periodStart: window.periodStart,
        periodEnd: window.periodEnd,
        practiceOrgCount: 0,
        practiceOrgSlugs: [],
        revenueCents: 0,
        revenueActual: null,
      }
    }

    const raw = await this.dataSource
      .getRepository(CdrInvoice)
      .createQueryBuilder('invoice')
      .select('COALESCE(SUM(CAST(invoice.total_amount_cents AS SIGNED)), 0)', 'totalCents')
      .where('invoice.orgId IN (:...orgIds)', { orgIds: rollup.orgIds })
      .andWhere('invoice.deactivatedAt IS NULL')
      .andWhere('invoice.issuedAt IS NOT NULL')
      .andWhere('invoice.issuedAt >= :start', { start: window.startInclusive })
      .andWhere('invoice.issuedAt < :endExclusive', { endExclusive: window.endExclusive })
      .andWhere('(invoice.status IS NULL OR invoice.status NOT IN (:...excludedStatuses))', {
        excludedStatuses: [...EXCLUDED_INVOICE_STATUSES],
      })
      .getRawOne<{ totalCents: string | number | null }>()

    const revenueCents = parseInt(String(raw?.totalCents ?? 0), 10) || 0

    return {
      horizon,
      computedAt,
      periodStart: window.periodStart,
      periodEnd: window.periodEnd,
      practiceOrgCount: rollup.orgIds.length,
      practiceOrgSlugs: rollup.orgSlugs,
      revenueCents,
      revenueActual: Math.round(revenueCents / 100),
    }
  }
}

export function createVcpPlannerActualsService(dataSource: DataSource): VcpPlannerActualsService {
  return new VcpPlannerActualsService(dataSource, new VcpOrgRollupService(dataSource))
}
