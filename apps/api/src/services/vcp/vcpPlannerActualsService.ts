import type { DataSource } from 'typeorm'
import {
  emptyVcpPlannerFacts,
  type VcpActualsHorizon,
  type VcpPlannerActualsResponse,
} from '@quiver/types'
import { queryVcpPlannerActiveDatabaseActuals } from './vcpPlannerActiveDatabaseActuals'
import { queryVcpPlannerActiveDatabaseDeclineActuals } from './vcpPlannerActiveDatabaseDeclineActuals'
import { queryVcpPlannerAverageTransactionPriceActuals } from './vcpPlannerAverageTransactionPriceActuals'
import { queryVcpPlannerHoursAvailableActuals } from './vcpPlannerHoursAvailableActuals'
import { computeRevenuePerHourActual } from './vcpPlannerRevenuePerHourActuals'
import {
  computeUtilizationActual,
  queryVcpPlannerUsedProviderHoursActuals,
} from './vcpPlannerUsedProviderHoursActuals'
import { queryVcpPlannerRevenueActuals } from './vcpPlannerRevenueActuals'
import { queryVcpPlannerUnitActuals } from './vcpPlannerUnitActuals'
import { queryVcpPlannerCloseRateActuals } from './vcpPlannerCloseRateActuals'
import { queryVcpPlannerNewPatientChannelActuals } from './vcpPlannerNewPatientChannelActuals'
import { queryVcpPlannerRepurchaseRateActuals } from './vcpPlannerRepurchaseRateActuals'
import { queryVcpPlannerTnsActuals } from './vcpPlannerTnsActuals'
import { queryVcpPlannerTpaEconomicsActuals } from './vcpPlannerTpaEconomicsActuals'
import { queryVcpPlannerPatientCohortFacts } from './vcpPlannerPatientCohortFacts'
import { queryVcpPlannerPatientOpportunityActuals } from './vcpPlannerPatientOpportunityActuals'
import { queryVcpPlannerVisitTimeActuals } from './vcpPlannerVisitTimeActuals'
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
    revenueMonthlySeries: null,
    totalUnitCountActual: null,
    tpaUnitCountActual: null,
    tpaUnitPercentActual: null,
    averageTransactionPriceActual: null,
    privateAverageTransactionPriceActual: null,
    tpaFitFeeActual: null,
    tpaAddlRevenueActual: null,
    activeDatabaseCountActual: null,
    activeDatabaseMonthlySeries: null,
    activeDatabaseDeclineRateActual: null,
    activeDatabaseDeclineMonthlySeries: null,
    hoursAvailableActual: null,
    hoursAvailableMonthlySeries: null,
    usedProviderHoursActual: null,
    utilizationActual: null,
    revenuePerHourActual: null,
    patientOppScheduledCountActual: null,
    patientOppScheduledMonthlySeries: null,
    patientOpportunityCountActual: null,
    patientOpportunityMonthlySeries: null,
    patientOppCompletedRateActual: null,
    closeRateActual: null,
    newPatientTpaCountActual: null,
    newPatientPrivateCountActual: null,
    bookedTpaSoldPrivateCountActual: null,
    bookedPrivateSoldTpaCountActual: null,
    tpaCloseRateActual: null,
    newPatientChannelMonthlySeries: null,
    repurchaseRateActual: null,
    patientTestedNotSoldCountActual: null,
    facts: emptyVcpPlannerFacts(),
    minutesSpentExistingActual: null,
    existingPatientsSeenActual: null,
    minutesSpentNewHelpedActual: null,
    minutesSpentNewNotHelpedActual: null,
    minutesSpentTpaHelpedActual: null,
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

    const [
      revenueActuals,
      unitActuals,
      atpActuals,
      tpaEconomicsActuals,
      activeDatabaseActuals,
      declineActuals,
      hoursActuals,
      usedHoursActuals,
      cohortFacts,
      opportunityActuals,
      visitTimeActuals,
      closeRateActuals,
      channelActuals,
      repurchaseRateActuals,
      tnsActuals,
    ] = await Promise.all([
      queryVcpPlannerRevenueActuals(this.dataSource, windowParams),
      queryVcpPlannerUnitActuals(this.dataSource, windowParams),
      queryVcpPlannerAverageTransactionPriceActuals(this.dataSource, windowParams),
      queryVcpPlannerTpaEconomicsActuals(this.dataSource, windowParams),
      queryVcpPlannerActiveDatabaseActuals(this.dataSource, windowParams),
      queryVcpPlannerActiveDatabaseDeclineActuals(this.dataSource, windowParams),
      queryVcpPlannerHoursAvailableActuals(this.dataSource, windowParams),
      queryVcpPlannerUsedProviderHoursActuals(this.dataSource, windowParams),
      queryVcpPlannerPatientCohortFacts(this.dataSource, windowParams),
      queryVcpPlannerPatientOpportunityActuals(this.dataSource, windowParams),
      queryVcpPlannerVisitTimeActuals(this.dataSource, windowParams),
      queryVcpPlannerCloseRateActuals(this.dataSource, windowParams),
      queryVcpPlannerNewPatientChannelActuals(this.dataSource, windowParams),
      queryVcpPlannerRepurchaseRateActuals(this.dataSource, windowParams),
      queryVcpPlannerTnsActuals(this.dataSource, windowParams),
    ])

    const { revenueCents, revenueActual } = revenueActuals

    return {
      horizon,
      computedAt,
      periodStart: window.periodStart,
      periodEnd: window.periodEnd,
      practiceOrgCount: rollup.orgIds.length,
      practiceOrgSlugs: rollup.orgSlugs,
      revenueCents,
      revenueActual,
      revenueMonthlySeries: revenueActuals.revenueMonthlySeries,
      totalUnitCountActual: unitActuals.totalUnitCountActual,
      tpaUnitCountActual: unitActuals.tpaUnitCountActual,
      tpaUnitPercentActual: unitActuals.tpaUnitPercentActual,
      averageTransactionPriceActual: atpActuals.averageTransactionPriceActual,
      privateAverageTransactionPriceActual: atpActuals.privateAverageTransactionPriceActual,
      tpaFitFeeActual: tpaEconomicsActuals.tpaFitFeeActual,
      tpaAddlRevenueActual: tpaEconomicsActuals.tpaAddlRevenueActual,
      activeDatabaseCountActual: activeDatabaseActuals.activeDatabaseCountActual,
      activeDatabaseMonthlySeries: activeDatabaseActuals.activeDatabaseMonthlySeries,
      activeDatabaseDeclineRateActual: declineActuals.activeDatabaseDeclineRateActual,
      activeDatabaseDeclineMonthlySeries: declineActuals.activeDatabaseDeclineMonthlySeries,
      hoursAvailableActual: hoursActuals.hoursAvailableActual,
      hoursAvailableMonthlySeries: hoursActuals.hoursAvailableMonthlySeries,
      usedProviderHoursActual: usedHoursActuals.usedProviderHoursActual,
      utilizationActual: computeUtilizationActual(
        usedHoursActuals.usedProviderHoursActual,
        hoursActuals.hoursAvailableActual,
      ),
      revenuePerHourActual:
        hoursActuals.hoursAvailableActual == null
          ? null
          : computeRevenuePerHourActual(revenueActual, hoursActuals.hoursAvailableActual),
      patientOppScheduledCountActual: opportunityActuals.patientOppScheduledCountActual,
      patientOppScheduledMonthlySeries: opportunityActuals.patientOppScheduledMonthlySeries,
      patientOpportunityCountActual: opportunityActuals.patientOpportunityCountActual,
      patientOpportunityMonthlySeries: opportunityActuals.patientOpportunityMonthlySeries,
      patientOppCompletedRateActual: opportunityActuals.patientOppCompletedRateActual,
      closeRateActual: closeRateActuals.closeRateActual,
      newPatientTpaCountActual: channelActuals.newPatientTpaCountActual,
      newPatientPrivateCountActual: channelActuals.newPatientPrivateCountActual,
      bookedTpaSoldPrivateCountActual: channelActuals.bookedTpaSoldPrivateCountActual,
      bookedPrivateSoldTpaCountActual: channelActuals.bookedPrivateSoldTpaCountActual,
      tpaCloseRateActual: channelActuals.tpaCloseRateActual,
      newPatientChannelMonthlySeries: channelActuals.newPatientChannelMonthlySeries,
      repurchaseRateActual: repurchaseRateActuals.repurchaseRateActual,
      patientTestedNotSoldCountActual: tnsActuals.patientTestedNotSoldCountActual,
      facts: cohortFacts,
      minutesSpentExistingActual: visitTimeActuals.minutesSpentExistingActual,
      existingPatientsSeenActual: visitTimeActuals.existingPatientsSeenActual,
      minutesSpentNewHelpedActual: visitTimeActuals.minutesSpentNewHelpedActual,
      minutesSpentNewNotHelpedActual: visitTimeActuals.minutesSpentNewNotHelpedActual,
      minutesSpentTpaHelpedActual: visitTimeActuals.minutesSpentTpaHelpedActual,
    }
  }
}

export function createVcpPlannerActualsService(dataSource: DataSource): VcpPlannerActualsService {
  return new VcpPlannerActualsService(dataSource, new VcpOrgRollupService(dataSource))
}
