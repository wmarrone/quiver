import { describe, expect, it } from 'vitest'
import type { VcpPlannerActualsResponse } from '@quiver/types'
import { emptyVcpPlannerFacts } from '@quiver/types'
import { DEFAULT_INPUTS } from '../defaults'
import { hydrateArchimedesFromPlannerActuals } from '../hydrateFromPlannerActuals'

function fakeActuals(
  overrides: Partial<VcpPlannerActualsResponse> = {},
): VcpPlannerActualsResponse {
  return {
    horizon: 'T12',
    computedAt: '2026-07-16T00:00:00.000Z',
    periodStart: '2025-07-01',
    periodEnd: '2026-06-30',
    practiceOrgCount: 2,
    practiceOrgSlugs: ['a', 'b'],
    revenueCents: 0,
    revenueActual: null,
    revenueMonthlySeries: null,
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
    patientOppScheduledCountActual: null,
    patientOppScheduledMonthlySeries: null,
    patientOpportunityCountActual: null,
    patientOpportunityMonthlySeries: null,
    patientOppCompletedRateActual: null,
    closeRateActual: null,
    repurchaseRateActual: null,
    patientTestedNotSoldCountActual: null,
    facts: emptyVcpPlannerFacts(),
    minutesSpentExistingActual: null,
    minutesSpentNewHelpedActual: null,
    minutesSpentNewNotHelpedActual: null,
    ...overrides,
  }
}

describe('hydrateArchimedesFromPlannerActuals', () => {
  it('keeps defaults when all actuals are null', () => {
    const result = hydrateArchimedesFromPlannerActuals(fakeActuals(), DEFAULT_INPUTS)
    expect(result).toEqual(DEFAULT_INPUTS)
  })

  it('maps T12 window totals to monthly rates and TPA share', () => {
    const result = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        horizon: 'T12',
        facts: {
          ...emptyVcpPlannerFacts(),
          newPatientCount: 120,
        },
        hoursAvailableActual: 1920,
        closeRateActual: 48,
        averageTransactionPriceActual: 3200,
        activeDatabaseCountActual: 1500,
        activeDatabaseDeclineRateActual: 8.5,
        repurchaseRateActual: 24,
        minutesSpentNewHelpedActual: 280,
        minutesSpentNewNotHelpedActual: 55,
        minutesSpentExistingActual: 40,
        tpaUnitPercentActual: 20,
      }),
      DEFAULT_INPUTS,
    )

    expect(result.availNew).toBe(10) // 120 / 12
    expect(result.availableHours).toBe(160) // 1920 / 12
    expect(result.closeRate).toBe(48)
    expect(result.atp).toBe(3200)
    expect(result.activeDatabase).toBe(1500)
    expect(result.declineRate).toBe(8.5)
    expect(result.declineIsAnnual).toBe(true)
    expect(result.repurchaseRate).toBe(2) // 24 / 12
    expect(result.timeNewHelped).toBe(280)
    expect(result.timeNewNotHelped).toBe(55)
    expect(result.timeOnExisting).toBe(40)
    expect(result.tpaEnabled).toBe(true)
    expect(result.tpaNew).toBeCloseTo(2.5) // 10 * (20/80)
    // TPA fee/close/time levers stay at defaults
    expect(result.tpaCloseRate).toBe(DEFAULT_INPUTS.tpaCloseRate)
    expect(result.tpaFitFee).toBe(DEFAULT_INPUTS.tpaFitFee)
    expect(result.tpaAddlRevenue).toBe(DEFAULT_INPUTS.tpaAddlRevenue)
    expect(result.tpaTimeHelped).toBe(DEFAULT_INPUTS.tpaTimeHelped)
  })

  it('uses T3 month divisor and leaves TPA off when percent is null', () => {
    const result = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        horizon: 'T3',
        facts: {
          ...emptyVcpPlannerFacts(),
          newPatientCount: 30,
        },
        hoursAvailableActual: 480,
        repurchaseRateActual: 9,
        tpaUnitPercentActual: null,
      }),
      DEFAULT_INPUTS,
    )

    expect(result.availNew).toBe(10) // 30 / 3
    expect(result.availableHours).toBe(160) // 480 / 3
    expect(result.repurchaseRate).toBe(3) // 9 / 3
    expect(result.tpaEnabled).toBe(DEFAULT_INPUTS.tpaEnabled)
    expect(result.tpaNew).toBe(DEFAULT_INPUTS.tpaNew)
  })

  it('does not enable TPA when unit percent is zero', () => {
    const result = hydrateArchimedesFromPlannerActuals(
      fakeActuals({ tpaUnitPercentActual: 0 }),
      DEFAULT_INPUTS,
    )
    expect(result.tpaEnabled).toBe(DEFAULT_INPUTS.tpaEnabled)
    expect(result.tpaNew).toBe(DEFAULT_INPUTS.tpaNew)
  })
})
