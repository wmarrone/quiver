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
  it('keeps defaults and empty pulledKeys when all actuals are null, TPA off', () => {
    const { inputs, pulledKeys } = hydrateArchimedesFromPlannerActuals(
      fakeActuals(),
      DEFAULT_INPUTS,
    )
    expect(inputs).toEqual({ ...DEFAULT_INPUTS, tpaEnabled: false })
    expect(pulledKeys).toEqual([])
  })

  it('maps T12 window totals to monthly rates and reports pulledKeys', () => {
    const { inputs, pulledKeys } = hydrateArchimedesFromPlannerActuals(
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

    expect(inputs.availNew).toBe(10) // 120 / 12
    expect(inputs.availableHours).toBe(160) // 1920 / 12
    expect(inputs.closeRate).toBe(48)
    expect(inputs.atp).toBe(3200)
    expect(inputs.activeDatabase).toBe(1500)
    expect(inputs.declineRate).toBe(8.5)
    expect(inputs.declineIsAnnual).toBe(true)
    expect(inputs.repurchaseRate).toBe(2) // 24 / 12
    expect(inputs.timeNewHelped).toBe(280)
    expect(inputs.timeNewNotHelped).toBe(55)
    expect(inputs.timeOnExisting).toBe(40)
    expect(inputs.tpaEnabled).toBe(true)
    expect(inputs.tpaNew).toBeCloseTo(2.5) // 10 * (20/80)
    // TPA fee/close/time levers stay at defaults
    expect(inputs.tpaCloseRate).toBe(DEFAULT_INPUTS.tpaCloseRate)
    expect(inputs.tpaFitFee).toBe(DEFAULT_INPUTS.tpaFitFee)
    expect(inputs.tpaAddlRevenue).toBe(DEFAULT_INPUTS.tpaAddlRevenue)
    expect(inputs.tpaTimeHelped).toBe(DEFAULT_INPUTS.tpaTimeHelped)

    expect(pulledKeys).toEqual([
      'availNew',
      'availableHours',
      'closeRate',
      'atp',
      'activeDatabase',
      'declineRate',
      'repurchaseRate',
      'timeNewHelped',
      'timeNewNotHelped',
      'timeOnExisting',
      'tpaNew',
    ])
  })

  it('uses T3 month divisor and leaves TPA off when percent is null', () => {
    const { inputs, pulledKeys } = hydrateArchimedesFromPlannerActuals(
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

    expect(inputs.availNew).toBe(10) // 30 / 3
    expect(inputs.availableHours).toBe(160) // 480 / 3
    expect(inputs.repurchaseRate).toBe(3) // 9 / 3
    expect(inputs.tpaEnabled).toBe(false)
    expect(inputs.tpaNew).toBe(DEFAULT_INPUTS.tpaNew)
    expect(pulledKeys).toEqual(['availNew', 'availableHours', 'repurchaseRate'])
  })

  it('turns TPA off when unit percent is zero', () => {
    const { inputs, pulledKeys } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({ tpaUnitPercentActual: 0 }),
      DEFAULT_INPUTS,
    )
    expect(inputs.tpaEnabled).toBe(false)
    expect(inputs.tpaNew).toBe(DEFAULT_INPUTS.tpaNew)
    expect(pulledKeys).toEqual([])
  })
})
