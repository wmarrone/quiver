import { describe, expect, it } from 'vitest'
import type { VcpPlannerActualsResponse } from '../../api/vcpPlanner.js'
import {
  getVcpPlannerHydratedActual,
  isVcpPlannerUserEditableActualField,
  listMissingVcpEquilibriumActualFields,
  VCP_PLANNER_USER_EDITABLE_ACTUAL_FIELDS,
} from '../plannerFields.js'
import { emptyVcpCalculatorMetrics } from '../helpers.js'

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
    averageTransactionPriceActual: 2500,
    privateAverageTransactionPriceActual: null,
    tpaFitFeeActual: null,
    tpaAddlRevenueActual: null,
    activeDatabaseCountActual: null,
    activeDatabaseMonthlySeries: null,
    activeDatabaseDeclineRateActual: 4,
    activeDatabaseDeclineMonthlySeries: null,
    hoursAvailableActual: 480,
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
    closeRateActual: 40,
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
      repurchaseOppCount: 0,
      repurchaseCohortMonthlySeries: [],
    },
    minutesSpentExistingActual: 50,
    existingPatientsSeenActual: 900,
    minutesSpentNewHelpedActual: 105,
    minutesSpentNewNotHelpedActual: 45,
    minutesSpentTpaHelpedActual: null,
    ...overrides,
  }
}

describe('getVcpPlannerHydratedActual', () => {
  it('maps equilibrium fields to planner actuals sources', () => {
    const actuals = mockActuals({ repurchaseRateActual: 25 })

    expect(getVcpPlannerHydratedActual('availableNewPatientCount', actuals)).toBe(42)
    expect(getVcpPlannerHydratedActual('repurchaseRate', actuals)).toBe(25)
    expect(getVcpPlannerHydratedActual('closeRate', actuals)).toBe(40)
    expect(getVcpPlannerHydratedActual('revenue', actuals)).toBeNull()
  })
})

describe('isVcpPlannerUserEditableActualField', () => {
  it('returns false when no static editable fields exist', () => {
    expect(VCP_PLANNER_USER_EDITABLE_ACTUAL_FIELDS).toHaveLength(0)
  })

  it('returns true for repurchase when hydration is null', () => {
    const actuals = mockActuals({ repurchaseRateActual: null })
    expect(isVcpPlannerUserEditableActualField('repurchaseRate', actuals)).toBe(true)
  })

  it('returns false for repurchase when hydration is present', () => {
    const actuals = mockActuals({ repurchaseRateActual: 25 })
    expect(isVcpPlannerUserEditableActualField('repurchaseRate', actuals)).toBe(false)
  })

  it('returns true for close rate when hydration is null', () => {
    const actuals = mockActuals({ closeRateActual: null })
    expect(isVcpPlannerUserEditableActualField('closeRate', actuals)).toBe(true)
  })

  it('returns false for non-equilibrium fields', () => {
    const actuals = mockActuals()
    expect(isVcpPlannerUserEditableActualField('revenue', actuals)).toBe(false)
  })

  it('returns false without actuals', () => {
    expect(isVcpPlannerUserEditableActualField('repurchaseRate')).toBe(false)
  })
})

describe('listMissingVcpEquilibriumActualFields', () => {
  it('lists all required fields when metrics are empty', () => {
    const missing = listMissingVcpEquilibriumActualFields(emptyVcpCalculatorMetrics())
    expect(missing).toHaveLength(9)
  })

  it('returns empty when all equilibrium actuals are set', () => {
    const metrics = emptyVcpCalculatorMetrics()
    metrics.availableNewPatientCount.actual = 1
    metrics.hoursAvailable.actual = 1
    metrics.minutesSpentNewHelped.actual = 1
    metrics.minutesSpentNewNotHelped.actual = 1
    metrics.minutesSpentExisting.actual = 1
    metrics.closeRate.actual = 1
    metrics.activeDatabaseDeclineRate.actual = 1
    metrics.averageTransactionPrice.actual = 1
    metrics.repurchaseRate.actual = 1

    expect(listMissingVcpEquilibriumActualFields(metrics)).toEqual([])
  })
})
