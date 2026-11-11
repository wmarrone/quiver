import type {
  ArchimedesInputs,
  FinancialForecastResponse,
  FinancialMonthToDateTotals,
  VcpPlannerActualsResponse,
  VcpPlannerFacts,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { DEFINITIONS } from '../catalog'
import { LEVER_ENTRY_IDS } from '../kpisCatalog'

const ACTUALS_ENVELOPE = new Set([
  'horizon',
  'computedAt',
  'periodStart',
  'periodEnd',
  'source',
  'scope',
  'practiceOrgCount',
  'practiceOrgSlugs',
  'facts',
  'breakdowns',
])

const FORECAST_ENVELOPE = new Set(['view', 'asOf'])

function owners(field: string): string[] {
  return DEFINITIONS.filter((item) => (item.fields as readonly string[]).includes(field)).map(
    (item) => item.id,
  )
}

function expectOneOwner(field: string): void {
  expect(owners(field), field).toHaveLength(1)
}

describe('definition completeness', () => {
  const actuals = {
    horizon: 'T3',
    computedAt: '2026-10-21T00:00:00.000Z',
    periodStart: '2026-07-01',
    periodEnd: '2026-09-30',
    source: 'live',
    scope: { kind: 'practice', locationCount: 0, excludesUnattributed: false },
    practiceOrgCount: 0,
    practiceOrgSlugs: [],
    revenueCents: 0,
    revenueActual: null,
    revenueMonthlySeries: null,
    breakdowns: {
      atp: { price_concession: 0, write_off: 0, negotiated_rate: 0, other: 0 },
      privateAtp: { price_concession: 0, write_off: 0, negotiated_rate: 0, other: 0 },
      tpaFit: { price_concession: 0, write_off: 0, negotiated_rate: 0, other: 0 },
      tpaAddl: { price_concession: 0, write_off: 0, negotiated_rate: 0, other: 0 },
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
    testApptCanceledCountActual: null,
    testApptNoShowRateActual: null,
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
    facts: {
      newPatientCount: null,
      newPatientCohortMonthlySeries: null,
      repurchaseOppCount: null,
      repurchaseCohortMonthlySeries: null,
    },
    minutesSpentExistingActual: null,
    existingPatientsSeenActual: null,
    minutesSpentNewHelpedActual: null,
    minutesSpentNewNotHelpedActual: null,
    minutesSpentTpaHelpedActual: null,
  } satisfies Required<VcpPlannerActualsResponse>

  const factProbe = actuals.facts satisfies VcpPlannerFacts

  const totals = {
    invoicedCents: '0',
    deliveredCents: '0',
    deliveredUnverifiedCents: '0',
    collectedCents: '0',
    adjustmentCents: '0',
    draftPaymentsCents: '0',
    refundsCents: '0',
  } satisfies FinancialMonthToDateTotals

  const forecast = {
    view: 'practice',
    asOf: '2026-10-21T00:00:00.000Z',
    opportunityVisits: [],
    billingQueue: [],
    upcomingInvoiced: [],
  } satisfies FinancialForecastResponse

  it('covers each planner metric once', () => {
    for (const key of Object.keys(actuals)) {
      if (ACTUALS_ENVELOPE.has(key)) continue
      expectOneOwner(`VcpPlannerActualsResponse.${key}`)
    }
    for (const key of Object.keys(factProbe)) {
      expectOneOwner(`VcpPlannerFacts.${key}`)
    }
  })

  it('covers each financial total and forecast panel once', () => {
    for (const key of Object.keys(totals)) {
      expectOneOwner(`FinancialMonthToDateTotals.${key}`)
    }
    for (const key of Object.keys(forecast)) {
      if (FORECAST_ENVELOPE.has(key)) continue
      expectOneOwner(`FinancialForecastResponse.${key}`)
    }
  })

  it('records the two fact fields as registry entries', () => {
    expect(owners('VcpPlannerFacts.newPatientCount')).toEqual(['vcp.new-patients'])
    expect(owners('VcpPlannerFacts.repurchaseOppCount')).toEqual(['vcp.repurchase-opportunity'])
  })

  it('points every field at a probed key, and every lever at its input', () => {
    const probed = new Set<string>()
    for (const key of Object.keys(actuals)) {
      if (!ACTUALS_ENVELOPE.has(key)) probed.add(`VcpPlannerActualsResponse.${key}`)
    }
    for (const key of Object.keys(factProbe)) probed.add(`VcpPlannerFacts.${key}`)
    for (const key of Object.keys(totals)) probed.add(`FinancialMonthToDateTotals.${key}`)
    for (const key of Object.keys(forecast)) {
      if (!FORECAST_ENVELOPE.has(key)) probed.add(`FinancialForecastResponse.${key}`)
    }
    for (const key of Object.keys(LEVER_ENTRY_IDS)) probed.add(`ArchimedesInputs.${key}`)
    const hydration = { existingSeenRate: 0 } satisfies Pick<ArchimedesInputs, 'existingSeenRate'>
    for (const key of Object.keys(hydration)) probed.add(`ArchimedesInputs.${key}`)

    for (const item of DEFINITIONS) {
      for (const field of item.fields) {
        expect(probed.has(field), `${item.id} ${field}`).toBe(true)
      }
    }
    for (const [key, id] of Object.entries(LEVER_ENTRY_IDS)) {
      const item = DEFINITIONS.find((entry) => entry.id === id)
      expect(item?.fields, id).toContain(`ArchimedesInputs.${key}`)
    }
  })
})
