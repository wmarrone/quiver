import { describe, expect, it } from 'vitest'
import type { VcpPlannerActualsResponse } from '@quiver/types'
import { emptyAdjustmentBuckets, emptyVcpPlannerFacts } from '@quiver/types'
import { DEFAULT_INPUTS } from '../defaults'
import {
  existingSeenRateCountPath,
  hydrateArchimedesFromPlannerActuals,
  repurchaseRateMonthlyPercent,
  residualRequiredKeys,
} from '../hydrateFromPlannerActuals'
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
    breakdowns: {
      atp: emptyAdjustmentBuckets(),
      privateAtp: emptyAdjustmentBuckets(),
      tpaFit: emptyAdjustmentBuckets(),
      tpaAddl: emptyAdjustmentBuckets(),
    },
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
    testApptNoShowRateActual: null,
    testApptCanceledCountActual: null,
    testApptCancelRateActual: null,
    opportunisticOppCountActual: null,
    opportunisticOppClosedCountActual: null,
    opportunisticCloseRateActual: null,
    opportunisticOppSharePercentActual: null,
    closeRateActual: null,
    newPatientTpaCountActual: null,
    newPatientPrivateCountActual: null,
    bookedTpaSoldPrivateCountActual: null,
    bookedPrivateSoldTpaCountActual: null,
    tpaCloseRateActual: null,
    newPatientChannelMonthlySeries: null,
    repurchaseRateActual: null,
    repurchasedCountActual: null,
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
    const { existingSeenRate: _seen, ...defaults } = DEFAULT_INPUTS
    expect(inputs).toEqual({ ...defaults, tpaEnabled: false })
    expect(inputs).not.toHaveProperty('existingSeenRate')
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
        hoursAvailableActual: 2100,
        usedProviderHoursActual: 1440,
        closeRateActual: 48,
        newPatientTpaCountActual: 24,
        newPatientPrivateCountActual: 96,
        bookedTpaSoldPrivateCountActual: null,
        bookedPrivateSoldTpaCountActual: null,
        averageTransactionPriceActual: 3200,
        privateAverageTransactionPriceActual: 4100,
        activeDatabaseCountActual: 1500,
        activeDatabaseDeclineMonthlySeries: [
          {
            periodStart: '2026-01-01',
            periodEnd: '2026-01-31',
            fellOutCount: 85,
            priorActiveCount: 1000,
            declineRatePercent: 8.5,
          },
        ],
        repurchasedCountActual: 30,
        activeDatabaseMonthlySeries: [
          { periodStart: '2026-01-01', periodEnd: '2026-01-31', count: 1500 },
        ],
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

    expect(inputs.availNew).toBe(8) // 96 / 12
    expect(inputs.tpaNew).toBeCloseTo(2) // 24 / 12
    expect(inputs.availNew + inputs.tpaNew).toBeCloseTo(10)
    expect(inputs.availableHours).toBe(175) // 2100 / 12; holds the new and repurchase minutes
    expect(inputs.usedHours).toBe(120) // 1440 / 12
    expect(inputs.closeRate).toBe(48)
    expect(inputs.atp).toBe(4100) // prefers private ATP
    expect(inputs.activeDatabase).toBe(1500)
    expect(inputs.declineRate).toBeCloseTo(100 * (1 - (1 - 85 / 1000) ** 12), 1)
    expect(inputs.declineIsAnnual).toBe(true)
    expect(inputs.repurchaseRate).toBe(2) // 100 * 30 / 1500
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
    expect(inputs.existingSeenRate).toEqual(expect.any(Number))
    expect(pulledKeys).toContain('usedHours')
  })

  it('does not fall back to blended ATP when private ATP is null', () => {
    const { inputs, pulledKeys } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        averageTransactionPriceActual: 3200,
        privateAverageTransactionPriceActual: null,
      }),
      DEFAULT_INPUTS,
    )
    expect(inputs.atp).toBe(DEFAULT_INPUTS.atp)
    expect(pulledKeys).not.toContain('atp')
  })

  it('keeps TPA economics defaults when TPA is on but economics actuals are null', () => {
    const { inputs, pulledKeys } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        facts: {
          ...emptyVcpPlannerFacts(),
          newPatientCount: 120,
        },
        newPatientPrivateCountActual: 96,
        newPatientTpaCountActual: 24,
        tpaFitFeeActual: null,
        tpaAddlRevenueActual: null,
        minutesSpentTpaHelpedActual: null,
      }),
      DEFAULT_INPUTS,
    )
    expect(inputs.tpaEnabled).toBe(true)
    expect(inputs.availNew).toBe(8) // 96 private / 12 months
    expect(inputs.tpaNew).toBeCloseTo(2) // 24 TPA / 12 months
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
        newPatientPrivateCountActual: 30,
        hoursAvailableActual: 480,
        tpaUnitCountActual: 0,
      }),
      DEFAULT_INPUTS,
    )

    expect(inputs.availNew).toBe(10) // 30 / 3
    expect(inputs.availableHours).toBe(160) // 480 / 3
    expect(inputs.repurchaseRate).toBe(DEFAULT_INPUTS.repurchaseRate)
    expect(inputs.tpaEnabled).toBe(false)
    expect(inputs.tpaNew).toBe(DEFAULT_INPUTS.tpaNew)
    expect(pulledKeys).toEqual(['availNew', 'availableHours'])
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
    expect(inputs).not.toHaveProperty('existingSeenRate')
    expect(calibration.method).toBe('unavailable')
  })

  it('calibrates existingSeenRate from the hours residual so measured used hours reconcile', () => {
    // Minimal demand so residual is positive and solvable.
    const { inputs, calibration } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        horizon: 'T12',
        newPatientPrivateCountActual: 0,
        newPatientTpaCountActual: 0,
        repurchasedCountActual: 0,
        activeDatabaseMonthlySeries: [
          { periodStart: '2026-01-01', periodEnd: '2026-01-31', count: 1200 },
        ],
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

  it('does not solve a residual when new and repurchase minutes exceed available hours', () => {
    const { inputs, calibration } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        horizon: 'T12',
        newPatientPrivateCountActual: 240,
        newPatientTpaCountActual: 0,
        repurchasedCountActual: 0,
        activeDatabaseMonthlySeries: [
          { periodStart: '2026-01-01', periodEnd: '2026-01-31', count: 1500 },
        ],
        hoursAvailableActual: 60, // 5 hours in the window: new-patient minutes exceed capacity
        usedProviderHoursActual: 120,
        activeDatabaseCountActual: 1500,
        minutesSpentExistingActual: 40,
        minutesSpentNewHelpedActual: 280,
        minutesSpentNewNotHelpedActual: 55,
        closeRateActual: 48,
        tpaUnitPercentActual: 0,
        existingPatientsSeenActual: 750,
      }),
      DEFAULT_INPUTS,
    )
    expect(calibration.method).toBe('count')
    expect(inputs.existingSeenRate).toBeCloseTo(750 / 1500)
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
    expect(calibration.method).toBe('unavailable')
    expect(inputs).not.toHaveProperty('existingSeenRate')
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
      newPatientPrivateCountActual: 0,
      newPatientTpaCountActual: 0,
      repurchasedCountActual: 0,
      activeDatabaseMonthlySeries: [
        { periodStart: '2026-01-01', periodEnd: '2026-01-31', count: 1200 },
      ],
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

  it('sets new-patient levers from the booked channel counts', () => {
    const { inputs } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        facts: {
          ...emptyVcpPlannerFacts(),
          newPatientCount: 120,
        },
        // The 20% unit mix is not used. The levers are the booked counts.
        tpaUnitPercentActual: 20,
        newPatientTpaCountActual: 30,
        newPatientPrivateCountActual: 90,
      }),
      DEFAULT_INPUTS,
    )
    expect(inputs.availNew).toBe(7.5) // 90 private / 12 months
    expect(inputs.tpaNew).toBeCloseTo(2.5) // 30 TPA / 12 months
    expect(inputs.availNew + inputs.tpaNew).toBeCloseTo(10)
    expect(inputs.tpaEnabled).toBe(true)
  })

  it('sets the repurchase lever from reversal-adjusted closes over the active database', () => {
    const { inputs } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        repurchasedCountActual: 2,
        activeDatabaseMonthlySeries: [
          { periodStart: '2026-01-01', periodEnd: '2026-01-31', count: 100 },
          { periodStart: '2026-02-01', periodEnd: '2026-02-28', count: 100 },
        ],
      }),
      DEFAULT_INPUTS,
    )
    expect(inputs.repurchaseRate).toBe(1)
    expect(repurchaseRateMonthlyPercent(fakeActuals({ repurchasedCountActual: 0 }))).toBeNull()
  })

  it('annualizes the unrounded pooled decline ratio', () => {
    const { inputs } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        activeDatabaseDeclineMonthlySeries: [
          {
            periodStart: '2026-01-01',
            periodEnd: '2026-01-31',
            fellOutCount: 10,
            priorActiveCount: 1000,
            declineRatePercent: 1,
          },
          {
            periodStart: '2026-02-01',
            periodEnd: '2026-02-28',
            fellOutCount: 40,
            priorActiveCount: 2000,
            declineRatePercent: 2,
          },
        ],
      }),
      DEFAULT_INPUTS,
    )
    expect(inputs.declineRate).toBeCloseTo(18.26, 1)
    expect(inputs.declineIsAnnual).toBe(true)
  })

  it('leaves existing-seen rate unset when a residual input was not pulled', () => {
    const keys = residualRequiredKeys({
      ...DEFAULT_INPUTS,
      availNew: 0,
      repurchaseRate: 0,
      availableHours: 0,
      tpaEnabled: false,
    })
    expect(keys).toContain('timeOnExisting')
    const { inputs, calibration } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({ usedProviderHoursActual: 100, activeDatabaseCountActual: 50 }),
      DEFAULT_INPUTS,
    )
    expect(calibration.method).toBe('unavailable')
    expect(inputs).not.toHaveProperty('existingSeenRate')
  })

  it('requires tpaTimeHelped itself when the TPA blend is in the residual', () => {
    const inputs = { ...DEFAULT_INPUTS, tpaEnabled: true, tpaNew: 4 }
    const keys = residualRequiredKeys(inputs)
    expect(keys).toContain('tpaTimeHelped')

    const { calibration } = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        horizon: 'T12',
        newPatientPrivateCountActual: 0,
        newPatientTpaCountActual: 48,
        repurchasedCountActual: 0,
        activeDatabaseMonthlySeries: [
          { periodStart: '2026-01-01', periodEnd: '2026-01-31', count: 1200 },
        ],
        hoursAvailableActual: 1920,
        usedProviderHoursActual: 480,
        activeDatabaseCountActual: 1200,
        minutesSpentExistingActual: 60,
        minutesSpentNewHelpedActual: 180,
        minutesSpentNewNotHelpedActual: 60,
        closeRateActual: 50,
        tpaCloseRateActual: 40,
        tpaUnitCountActual: 1,
      }),
      DEFAULT_INPUTS,
    )
    expect(calibration.method).not.toBe('residual')
  })

  it('uses each residualRequiredKeys branch', () => {
    const month = { periodStart: '2026-01-01', periodEnd: '2026-01-31', count: 100 }
    const measured = {
      usedProviderHoursActual: 120,
      activeDatabaseCountActual: 100,
      minutesSpentExistingActual: 45,
      newPatientPrivateCountActual: 0,
      newPatientTpaCountActual: 0,
      tpaUnitCountActual: 0,
      repurchasedCountActual: 0,
      activeDatabaseMonthlySeries: [month],
      hoursAvailableActual: 0,
    }
    expect(
      hydrateArchimedesFromPlannerActuals(fakeActuals(measured), DEFAULT_INPUTS).calibration.method,
    ).toBe('residual')

    const counted = hydrateArchimedesFromPlannerActuals(
      fakeActuals({
        ...measured,
        minutesSpentExistingActual: null,
        existingPatientsSeenActual: 20,
      }),
      DEFAULT_INPUTS,
    )
    expect(counted.calibration.method).toBe('count')

    expect(
      hydrateArchimedesFromPlannerActuals(
        fakeActuals({ ...measured, newPatientPrivateCountActual: null }),
        DEFAULT_INPUTS,
      ).calibration.method,
    ).not.toBe('residual')

    expect(
      hydrateArchimedesFromPlannerActuals(
        fakeActuals({ ...measured, newPatientTpaCountActual: null, tpaUnitCountActual: 1 }),
        DEFAULT_INPUTS,
      ).calibration.method,
    ).not.toBe('residual')

    expect(
      hydrateArchimedesFromPlannerActuals(
        fakeActuals({ ...measured, closeRateActual: null }),
        DEFAULT_INPUTS,
      ).calibration.method,
    ).toBe('residual')

    expect(
      hydrateArchimedesFromPlannerActuals(
        fakeActuals({ ...measured, newPatientPrivateCountActual: 120, closeRateActual: null }),
        DEFAULT_INPUTS,
      ).calibration.method,
    ).not.toBe('residual')

    expect(
      hydrateArchimedesFromPlannerActuals(
        fakeActuals({
          ...measured,
          newPatientTpaCountActual: 12,
          minutesSpentTpaHelpedActual: 90,
          tpaCloseRateActual: null,
        }),
        DEFAULT_INPUTS,
      ).calibration.method,
    ).not.toBe('residual')

    expect(
      hydrateArchimedesFromPlannerActuals(
        fakeActuals({
          ...measured,
          repurchasedCountActual: null,
          activeDatabaseMonthlySeries: null,
        }),
        DEFAULT_INPUTS,
      ).calibration.method,
    ).not.toBe('residual')

    expect(
      hydrateArchimedesFromPlannerActuals(
        fakeActuals({ ...measured, hoursAvailableActual: null }),
        DEFAULT_INPUTS,
      ).calibration.method,
    ).not.toBe('residual')
  })

  it('clamps the count path at 24 and never reports a missing count as 1', () => {
    const actuals = fakeActuals({
      existingPatientsSeenActual: 250,
      activeDatabaseCountActual: 100,
    })
    expect(existingSeenRateCountPath(actuals, 1)).toBe(30)
    const hydrated = hydrateArchimedesFromPlannerActuals(actuals, DEFAULT_INPUTS, 1)
    expect(hydrated.calibration).toEqual({ method: 'count', existingSeenRate: 24 })
    expect(hydrated.inputs.existingSeenRate).toBe(24)

    const missing = hydrateArchimedesFromPlannerActuals(fakeActuals(), DEFAULT_INPUTS)
    expect(missing.calibration).toEqual({ method: 'unavailable', existingSeenRate: null })
    expect(missing.inputs).not.toHaveProperty('existingSeenRate')
  })
})
