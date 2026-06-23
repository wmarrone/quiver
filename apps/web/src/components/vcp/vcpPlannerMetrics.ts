import type {
  VcpActualsHorizon,
  VcpCalculatorMetrics,
  VcpMetricTriple,
  VcpPlannerActualsResponse,
} from '@quiver/types'

export function horizonLabel(horizon: VcpActualsHorizon): string {
  return horizon === 'T3' ? 'T3 (3 months)' : 'T12 (12 months)'
}

function mergeEquilibriumActual(
  hydrated: number | null,
  current: VcpMetricTriple,
): VcpMetricTriple {
  return { ...current, actual: hydrated ?? current.actual }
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
    averageTransactionPrice: mergeEquilibriumActual(
      actuals.averageTransactionPriceActual,
      metrics.averageTransactionPrice,
    ),
    activeDatabaseCount: {
      ...metrics.activeDatabaseCount,
      actual: actuals.activeDatabaseCountActual,
    },
    activeDatabaseDeclineRate: mergeEquilibriumActual(
      actuals.activeDatabaseDeclineRateActual,
      metrics.activeDatabaseDeclineRate,
    ),
    hoursAvailable: mergeEquilibriumActual(actuals.hoursAvailableActual, metrics.hoursAvailable),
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
    patientTestedNotSoldCount: {
      ...metrics.patientTestedNotSoldCount,
      actual: actuals.patientTestedNotSoldCountActual,
    },
    availableNewPatientCount: mergeEquilibriumActual(
      actuals.facts.newPatientCount,
      metrics.availableNewPatientCount,
    ),
    closeRate: mergeEquilibriumActual(actuals.closeRateActual, metrics.closeRate),
    repurchaseRate: mergeEquilibriumActual(actuals.repurchaseRateActual, metrics.repurchaseRate),
    minutesSpentExisting: mergeEquilibriumActual(
      actuals.minutesSpentExistingActual,
      metrics.minutesSpentExisting,
    ),
    minutesSpentNewHelped: mergeEquilibriumActual(
      actuals.minutesSpentNewHelpedActual,
      metrics.minutesSpentNewHelped,
    ),
    minutesSpentNewNotHelped: mergeEquilibriumActual(
      actuals.minutesSpentNewNotHelpedActual,
      metrics.minutesSpentNewNotHelped,
    ),
  }
}
