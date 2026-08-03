import { describe, expect, it } from 'vitest'
import { emptyVcpCalculatorMetrics } from '@quiver/types'
import { mergePlannerActualsIntoMetrics } from '@/components/vcp/vcpPlannerMetrics'
import type { VcpPlannerActualsResponse } from '@quiver/types'

function mockActuals(
  overrides: Partial<VcpPlannerActualsResponse> = {},
): VcpPlannerActualsResponse {
  return {
    horizon: 'T12',
    computedAt: '2026-06-04T00:00:00.000Z',
    periodStart: '2025-06-01',
    periodEnd: '2026-05-31',
    practiceOrgCount: 1,
    practiceOrgSlugs: ['practice-a'],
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
    usedProviderHoursMonthlySeries: null,
    utilizationActual: null,
    revenuePerHourActual: null,
    patientOppScheduledCountActual: null,
    patientOppScheduledMonthlySeries: null,
    patientOpportunityCountActual: null,
    patientOpportunityMonthlySeries: null,
    patientOppCompletedRateActual: null,
    patientOppScheduledCompletedCountActual: null,
    testApptScheduledCountActual: null,
    testApptKeptCountActual: null,
    testApptNoShowCountActual: null,
    testApptCanceledCountActual: null,
    opportunisticOppCountActual: null,
    opportunisticOppClosedCountActual: null,
    opportunisticOppSharePercentActual: null,
    closeRateActual: null,
    newPatientTpaCountActual: null,
    newPatientPrivateCountActual: null,
    bookedTpaSoldPrivateCountActual: null,
    bookedPrivateSoldTpaCountActual: null,
    tpaCloseRateActual: null,
    newPatientChannelMonthlySeries: null,
    repurchaseRateActual: null,
    patientTestedNotSoldCountActual: null,
    facts: {
      newPatientCount: 42,
      newPatientCohortMonthlySeries: [],
      repurchaseOppCount: 8,
      repurchaseCohortMonthlySeries: [],
    },
    minutesSpentExistingActual: null,
    existingPatientsSeenActual: null,
    minutesSpentNewHelpedActual: null,
    minutesSpentNewNotHelpedActual: null,
    minutesSpentTpaHelpedActual: null,
    ...overrides,
  }
}

describe('mergePlannerActualsIntoMetrics', () => {
  it('hydrates AV NEW from facts.newPatientCount', () => {
    const metrics = emptyVcpCalculatorMetrics()
    const actuals = mockActuals()

    const merged = mergePlannerActualsIntoMetrics(metrics, actuals)

    expect(merged.availableNewPatientCount.actual).toBe(42)
  })

  it('hydrates repurchase rate from repurchaseRateActual', () => {
    const metrics = emptyVcpCalculatorMetrics()
    metrics.repurchaseRate.actual = 5
    const actuals = mockActuals({ repurchaseRateActual: 25 })

    const merged = mergePlannerActualsIntoMetrics(metrics, actuals)

    expect(merged.repurchaseRate.actual).toBe(25)
  })

  it('preserves user repurchase rate when hydration is null', () => {
    const metrics = emptyVcpCalculatorMetrics()
    metrics.repurchaseRate.actual = 5
    const actuals = mockActuals({ repurchaseRateActual: null })

    const merged = mergePlannerActualsIntoMetrics(metrics, actuals)

    expect(merged.repurchaseRate.actual).toBe(5)
  })

  it('hydrates TNS from patientTestedNotSoldCountActual', () => {
    const metrics = emptyVcpCalculatorMetrics()
    const actuals = mockActuals({ patientTestedNotSoldCountActual: 18 })

    const merged = mergePlannerActualsIntoMetrics(metrics, actuals)

    expect(merged.patientTestedNotSoldCount.actual).toBe(18)
  })

  it('preserves user close rate when hydration is null', () => {
    const metrics = emptyVcpCalculatorMetrics()
    metrics.closeRate.actual = 12
    const actuals = mockActuals({ closeRateActual: null })

    const merged = mergePlannerActualsIntoMetrics(metrics, actuals)

    expect(merged.closeRate.actual).toBe(12)
  })

  it('does not merge when practiceOrgCount is zero', () => {
    const metrics = emptyVcpCalculatorMetrics()
    const actuals = mockActuals({ practiceOrgCount: 0 })

    const merged = mergePlannerActualsIntoMetrics(metrics, actuals)

    expect(merged.availableNewPatientCount.actual).toBeNull()
    expect(merged.repurchaseRate.actual).toBeNull()
  })
})
