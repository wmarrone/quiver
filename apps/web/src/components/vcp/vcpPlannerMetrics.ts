import type {
  VcpActualsHorizon,
  VcpCalculatorMetrics,
  VcpPlannerActualsResponse,
} from '@quiver/types'

export function horizonLabel(horizon: VcpActualsHorizon): string {
  return horizon === 'T3' ? 'T3 (3 months)' : 'T12 (12 months)'
}

export function mergePlannerActualsIntoMetrics(
  metrics: VcpCalculatorMetrics,
  actuals: VcpPlannerActualsResponse | undefined,
): VcpCalculatorMetrics {
  if (actuals == null || actuals.practiceOrgCount === 0) {
    return metrics
  }

  return {
    ...metrics,
    revenue: { ...metrics.revenue, actual: actuals.revenueActual },
    totalUnitCount: { ...metrics.totalUnitCount, actual: actuals.totalUnitCountActual },
    tpaUnitCount: { ...metrics.tpaUnitCount, actual: actuals.tpaUnitCountActual },
    tpaUnitPercent: { ...metrics.tpaUnitPercent, actual: actuals.tpaUnitPercentActual },
    averageTransactionPrice: {
      ...metrics.averageTransactionPrice,
      actual: actuals.averageTransactionPriceActual,
    },
    activeDatabaseCount: {
      ...metrics.activeDatabaseCount,
      actual: actuals.activeDatabaseCountActual,
    },
    activeDatabaseDeclineRate: {
      ...metrics.activeDatabaseDeclineRate,
      actual: actuals.activeDatabaseDeclineRateActual,
    },
    hoursAvailable: {
      ...metrics.hoursAvailable,
      actual: actuals.hoursAvailableActual,
    },
    revenuePerHour: {
      ...metrics.revenuePerHour,
      actual: actuals.revenuePerHourActual,
    },
    patientOppScheduledCount: {
      ...metrics.patientOppScheduledCount,
      actual: actuals.patientOppScheduledCountActual,
    },
    patientOpportunityCount: {
      ...metrics.patientOpportunityCount,
      actual: actuals.patientOpportunityCountActual,
    },
    patientOppCompletedRate: {
      ...metrics.patientOppCompletedRate,
      actual: actuals.patientOppCompletedRateActual,
    },
    availableNewPatientCount: {
      ...metrics.availableNewPatientCount,
      actual: actuals.facts.newPatientCount,
    },
    closeRate: {
      ...metrics.closeRate,
      actual: actuals.closeRateActual,
    },
    repurchaseRate: {
      ...metrics.repurchaseRate,
      actual: actuals.repurchaseRateActual,
    },
    minutesSpentExisting: {
      ...metrics.minutesSpentExisting,
      actual: actuals.minutesSpentExistingActual,
    },
    minutesSpentNewHelped: {
      ...metrics.minutesSpentNewHelped,
      actual: actuals.minutesSpentNewHelpedActual,
    },
    minutesSpentNewNotHelped: {
      ...metrics.minutesSpentNewNotHelped,
      actual: actuals.minutesSpentNewNotHelpedActual,
    },
  }
}
