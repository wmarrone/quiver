import { describe, expect, it } from 'vitest'
import type { VcpPlannerActualsResponse } from '@quiver/types'
import { emptyVcpPlannerFacts } from '@quiver/types'
import { DEFAULT_INPUTS } from '../defaults'
import { hydrateArchimedesFromPlannerActuals } from '../hydrateFromPlannerActuals'
import { runSimulate } from '../runSimulate'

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
    facts: emptyVcpPlannerFacts(),
    minutesSpentExistingActual: null,
    existingPatientsSeenActual: null,
    minutesSpentNewHelpedActual: null,
    minutesSpentNewNotHelpedActual: null,
    minutesSpentTpaHelpedActual: null,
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

  it('maps T12 window totals to monthly rates and hydrates TPA economics', () => {
    const { inputs, pulledKeys } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        horizon: 'T12',
        facts: {
          ...emptyVcpPlannerFacts(),
          newPatientCount: 120,
        },
        hoursAvailableActual: 1920,
        usedProviderHoursActual: 1440,
        closeRateActual: 48,
        newPatientTpaCountActual: null,
        newPatientPrivateCountActual: null,
        bookedTpaSoldPrivateCountActual: null,
        bookedPrivateSoldTpaCountActual: null,
        averageTransactionPriceActual: 3200,
        privateAverageTransactionPriceActual: 4100,
        activeDatabaseCountActual: 1500,
        activeDatabaseDeclineRateActual: 8.5,
        repurchaseRateActual: 24,
        minutesSpentNewHelpedActual: 280,
        minutesSpentNewNotHelpedActual: 55,
        minutesSpentExistingActual: 40,
        tpaUnitPercentActual: 20,
        tpaCloseRateActual: 72,
        tpaFitFeeActual: 700,
        tpaAddlRevenueActual: 125,
        minutesSpentTpaHelpedActual: 240,
      }),
      DEFAULT_INPUTS,
    )

    // Total new-patient cohort (120 / 12 = 10) is conserved and split by unit mix.
    expect(inputs.availNew).toBe(8) // 10 * (1 - 0.20)
    expect(inputs.tpaNew).toBeCloseTo(2) // 10 * 0.20
    expect(inputs.availNew + inputs.tpaNew).toBeCloseTo(10)
    expect(inputs.availableHours).toBe(160) // 1920 / 12
    expect(inputs.usedHours).toBe(120) // 1440 / 12
    expect(inputs.closeRate).toBe(48)
    expect(inputs.atp).toBe(4100) // prefers private ATP
    expect(inputs.activeDatabase).toBe(1500)
    expect(inputs.declineRate).toBe(8.5)
    expect(inputs.declineIsAnnual).toBe(true)
    expect(inputs.repurchaseRate).toBe(2) // 24 / 12
    expect(inputs.timeNewHelped).toBe(280)
    expect(inputs.timeNewNotHelped).toBe(55)
    expect(inputs.timeOnExisting).toBe(40)
    expect(inputs.tpaEnabled).toBe(true)
    expect(inputs.tpaCloseRate).toBe(72)
    expect(inputs.tpaFitFee).toBe(700)
    expect(inputs.tpaAddlRevenue).toBe(125)
    expect(inputs.tpaTimeHelped).toBe(240)

    expect(pulledKeys).toEqual([
      'availNew',
      'tpaNew',
      'availableHours',
      'usedHours',
      'closeRate',
      'atp',
      'activeDatabase',
      'declineRate',
      'repurchaseRate',
      'timeNewHelped',
      'timeNewNotHelped',
      'timeOnExisting',
      'tpaCloseRate',
      'tpaFitFee',
      'tpaAddlRevenue',
      'tpaTimeHelped',
    ])
    // Modelled new+rep exceeds available capacity → residual path bails out;
    // count fallback has no seen patients → keeps DEFAULT_INPUTS.existingSeenRate.
    expect(inputs.existingSeenRate).toBe(DEFAULT_INPUTS.existingSeenRate)
    expect(pulledKeys).toContain('usedHours')
  })

  it('falls back to blended ATP when private ATP is null', () => {
    const { inputs } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        averageTransactionPriceActual: 3200,
        privateAverageTransactionPriceActual: null,
      }),
      DEFAULT_INPUTS,
    )
    expect(inputs.atp).toBe(3200)
  })

  it('keeps TPA economics defaults when TPA is on but economics actuals are null', () => {
    const { inputs, pulledKeys } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        facts: {
          ...emptyVcpPlannerFacts(),
          newPatientCount: 120,
        },
        tpaUnitPercentActual: 20,
        tpaFitFeeActual: null,
        tpaAddlRevenueActual: null,
        minutesSpentTpaHelpedActual: null,
      }),
      DEFAULT_INPUTS,
    )
    expect(inputs.tpaEnabled).toBe(true)
    expect(inputs.availNew).toBe(8) // 10 * (1 - 0.20)
    expect(inputs.tpaNew).toBeCloseTo(2) // 10 * 0.20 — total conserved
    expect(inputs.tpaFitFee).toBe(DEFAULT_INPUTS.tpaFitFee)
    expect(inputs.tpaAddlRevenue).toBe(DEFAULT_INPUTS.tpaAddlRevenue)
    expect(inputs.tpaTimeHelped).toBe(DEFAULT_INPUTS.tpaTimeHelped)
    expect(inputs.tpaCloseRate).toBe(DEFAULT_INPUTS.tpaCloseRate)
    expect(pulledKeys).toEqual(['availNew', 'tpaNew'])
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

  it('falls back to count-based existingSeenRate when used hours are missing (T12)', () => {
    const { inputs, calibration } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        horizon: 'T12',
        activeDatabaseCountActual: 2000,
        minutesSpentExistingActual: 60,
        existingPatientsSeenActual: 800,
        usedProviderHoursActual: null,
      }),
      DEFAULT_INPUTS,
    )
    // T12: annualized seen == seen; rate = 800 / 2000.
    expect(inputs.existingSeenRate).toBeCloseTo(0.4)
    expect(inputs.timeOnExisting).toBe(60)
    expect(calibration.method).toBe('count')
  })

  it('annualizes seen patients for T3 on the count-based fallback', () => {
    const { inputs, calibration } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        horizon: 'T3',
        activeDatabaseCountActual: 2000,
        minutesSpentExistingActual: 60,
        existingPatientsSeenActual: 300,
        usedProviderHoursActual: null,
      }),
      DEFAULT_INPUTS,
    )
    // T3: annualized seen = 300 * (12/3) = 1200; rate = 1200 / 2000.
    expect(inputs.existingSeenRate).toBeCloseTo(0.6)
    expect(calibration.method).toBe('count')
  })

  it('keeps existingSeenRate at default when residual and count inputs are missing', () => {
    const { inputs, calibration } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        minutesSpentExistingActual: 60,
        existingPatientsSeenActual: null,
        activeDatabaseCountActual: 2000,
        usedProviderHoursActual: null,
      }),
      DEFAULT_INPUTS,
    )
    expect(inputs.existingSeenRate).toBe(DEFAULT_INPUTS.existingSeenRate)
    expect(calibration.method).toBe('count')
  })

  it('calibrates existingSeenRate from the hours residual so measured used hours reconcile', () => {
    // Minimal demand so residual is positive and solvable.
    const { inputs, calibration } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        horizon: 'T12',
        facts: { ...emptyVcpPlannerFacts(), newPatientCount: 0 },
        hoursAvailableActual: 1920, // 160 / mo
        usedProviderHoursActual: 480, // 40 / mo
        activeDatabaseCountActual: 1200,
        minutesSpentExistingActual: 60,
        repurchaseRateActual: 0,
        closeRateActual: 50,
        minutesSpentNewHelpedActual: 120,
        minutesSpentNewNotHelpedActual: 60,
        existingPatientsSeenActual: 100, // count path would give ~0.083
      }),
      DEFAULT_INPUTS,
    )
    // new+rep = 0; measured = 40*60 = 2400 min; denom = 1200*(60/12) = 6000
    // rate = 2400/6000 = 0.4
    expect(calibration.method).toBe('residual')
    expect(inputs.existingSeenRate).toBeCloseTo(0.4)
    expect(calibration.measuredUsedMinutesPerMonth).toBeCloseTo(2400)
    expect(calibration.modeledNonExistingMinutesPerMonth).toBeCloseTo(0)
  })

  it('clamps residual existingSeenRate to 0 when modelled new+repurchase exceeds measured hours', () => {
    const { inputs, calibration } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        horizon: 'T12',
        facts: { ...emptyVcpPlannerFacts(), newPatientCount: 240 },
        hoursAvailableActual: 1920,
        usedProviderHoursActual: 120, // 10 / mo — far below modelled load
        activeDatabaseCountActual: 1500,
        minutesSpentExistingActual: 40,
        minutesSpentNewHelpedActual: 280,
        minutesSpentNewNotHelpedActual: 55,
        closeRateActual: 48,
        repurchaseRateActual: 0,
        tpaUnitPercentActual: 0,
      }),
      DEFAULT_INPUTS,
    )
    expect(calibration.method).toBe('residual')
    expect(inputs.existingSeenRate).toBe(0)
  })

  it('falls back to count when activeDatabase actual is missing and count inputs exist', () => {
    const { inputs, calibration } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        horizon: 'T12',
        usedProviderHoursActual: null,
        activeDatabaseCountActual: null,
        existingPatientsSeenActual: 400,
        minutesSpentExistingActual: 60,
      }),
      DEFAULT_INPUTS,
    )
    expect(calibration.method).toBe('count')
    expect(inputs.existingSeenRate).toBe(DEFAULT_INPUTS.existingSeenRate)
    expect(inputs.activeDatabase).toBe(DEFAULT_INPUTS.activeDatabase)
  })

  it('falls back to count when timeOnExisting blocks the hours residual', () => {
    const { inputs, calibration } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        horizon: 'T12',
        usedProviderHoursActual: 480,
        activeDatabaseCountActual: 1200,
        existingPatientsSeenActual: 600,
        minutesSpentExistingActual: null,
      }),
      { ...DEFAULT_INPUTS, timeOnExisting: 0 },
    )
    expect(calibration.method).toBe('count')
    expect(inputs.existingSeenRate).toBeCloseTo(0.5)
  })

  it('uses count fallback when capacity clipping invalidates the hours residual', () => {
    const { inputs, calibration } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        horizon: 'T12',
        facts: { ...emptyVcpPlannerFacts(), newPatientCount: 240 },
        hoursAvailableActual: 1920,
        usedProviderHoursActual: 1440,
        activeDatabaseCountActual: 1500,
        minutesSpentExistingActual: 40,
        minutesSpentNewHelpedActual: 280,
        minutesSpentNewNotHelpedActual: 55,
        closeRateActual: 48,
        repurchaseRateActual: 24,
        existingPatientsSeenActual: 750,
      }),
      DEFAULT_INPUTS,
    )
    expect(calibration.method).toBe('count')
    expect(inputs.existingSeenRate).toBeCloseTo(750 / 1500)
  })

  it('demand-mode simulate reconciles hydrated used hours and utilization', () => {
    const actuals = fakeActuals({
      horizon: 'T12',
      facts: { ...emptyVcpPlannerFacts(), newPatientCount: 0 },
      hoursAvailableActual: 1920,
      usedProviderHoursActual: 480,
      activeDatabaseCountActual: 1200,
      minutesSpentExistingActual: 60,
      repurchaseRateActual: 0,
      closeRateActual: 50,
      minutesSpentNewHelpedActual: 120,
      minutesSpentNewNotHelpedActual: 60,
    })
    const { inputs, calibration } = hydrateArchimedesFromPlannerActuals(actuals, DEFAULT_INPUTS)
    expect(calibration.method).toBe('residual')

    const measuredUsedHoursPerMonth = actuals.usedProviderHoursActual! / 12
    const measuredUtil = measuredUsedHoursPerMonth / inputs.availableHours

    const res = runSimulate({
      base: inputs,
      horizon: 12,
      includeSensitivity: false,
      baseThroughputSource: 'demand',
    })

    expect(res.base.usedHoursResolved).toBeCloseTo(measuredUsedHoursPerMonth, 1)
    expect(res.base.utilNow).toBeCloseTo(measuredUtil, 0.02)
  })

  it('prefers booked-channel share over HAID unit mix', () => {
    const { inputs } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        facts: {
          ...emptyVcpPlannerFacts(),
          newPatientCount: 120,
        },
        // Unit mix says 20% TPA, but booked channel says 25% TPA (30/120).
        tpaUnitPercentActual: 20,
        newPatientTpaCountActual: 30,
        newPatientPrivateCountActual: 90,
      }),
      DEFAULT_INPUTS,
    )
    expect(inputs.availNew).toBe(7.5) // 10 * (1 - 0.25)
    expect(inputs.tpaNew).toBeCloseTo(2.5) // 10 * 0.25
    expect(inputs.availNew + inputs.tpaNew).toBeCloseTo(10)
    expect(inputs.tpaEnabled).toBe(true)
  })
})
