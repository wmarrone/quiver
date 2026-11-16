import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyVcpPlannerFacts } from '@quiver/types'

import { createArchimedesController } from '../archimedesController'
import { DEFAULT_INPUTS } from '../../services/archimedes/defaults'
import { testPrincipal } from '../../__tests__/testPrincipal'

const getActuals = vi.fn()
const getBreakout = vi.fn()

vi.mock('../../services/vcp/vcpPlannerActualsService', () => ({
  createVcpPlannerActualsService: () => ({ getActuals }),
}))

vi.mock('../../services/vcp/vcpPlannerBreakoutService', () => ({
  createVcpPlannerBreakoutService: () => ({ getBreakout }),
}))

function makeRes(): { res: Response; bag: { body?: unknown; status?: number } } {
  const bag: { body?: unknown; status?: number } = {}
  const res = {
    status(c: number) {
      bag.status = c
      return this
    },
    type() {
      return this
    },
    json(b: unknown) {
      bag.body = b
      return this
    },
  } as unknown as Response
  return { res, bag }
}

function makeReq(
  principal: ReturnType<typeof testPrincipal>,
  opts: { query?: Record<string, string>; body?: unknown },
): Request {
  return {
    principal,
    query: opts.query ?? {},
    body: opts.body ?? {},
  } as unknown as Request
}

describe('archimedesController planner routes', () => {
  const controller = createArchimedesController({} as DataSource)
  const principal = testPrincipal({ userId: 1, orgId: 10 })

  beforeEach(() => {
    vi.clearAllMocks()
    getBreakout.mockResolvedValue({
      nodes: [],
      periodStart: '2025-07-01',
      periodEnd: '2026-06-30',
      practiceOrgCount: 0,
      actualsHorizon: 'T12',
      source: 'snapshot',
    })
    getActuals.mockResolvedValue({
      horizon: 'T12',
      computedAt: '2026-07-16T00:00:00.000Z',
      periodStart: '2025-07-01',
      periodEnd: '2026-06-30',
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
      facts: emptyVcpPlannerFacts(),
      minutesSpentExistingActual: null,
      existingPatientsSeenActual: null,
      minutesSpentNewHelpedActual: null,
      minutesSpentNewNotHelpedActual: null,
      minutesSpentTpaHelpedActual: null,
      source: 'snapshot',
    })
  })

  it('plannerHydrate loads org actuals', async () => {
    const { res, bag } = makeRes()
    await controller.plannerHydrate(makeReq(principal, { query: { horizon: 'T12' } }), res, vi.fn())

    expect(getActuals).toHaveBeenCalledOnce()
    expect(getActuals).toHaveBeenCalledWith(10, 'T12', { homeOrgId: 10 })
    expect(bag.body).toMatchObject({
      actualsHorizon: 'T12',
      pulledKeys: expect.any(Array),
    })
  })

  it('plannerHydrate passes granted locationIds for unit-scoped callers', async () => {
    const unitPrincipal = testPrincipal({
      userId: 1,
      orgId: 10,
      nonclinicalScope: {
        kind: 'units',
        operatingUnitIds: [7],
        operatingUnitSlugs: ['waterloo'],
        locationIds: [101, 102],
      },
    })
    const { res } = makeRes()
    await controller.plannerHydrate(
      makeReq(unitPrincipal, { query: { horizon: 'T12' } }),
      res,
      vi.fn(),
    )
    expect(getActuals).toHaveBeenCalledWith(10, 'T12', {
      locationIds: [101, 102],
      scopeKind: 'operating_unit',
      homeOrgId: 10,
    })
  })

  it('plannerHydrate 403 when the caller has no non-clinical grant', async () => {
    const nonePrincipal = testPrincipal({
      userId: 1,
      orgId: 10,
      nonclinicalScope: { kind: 'none' },
    })
    const { res, bag } = makeRes()
    await controller.plannerHydrate(
      makeReq(nonePrincipal, { query: { horizon: 'T12' } }),
      res,
      vi.fn(),
    )
    expect(bag.status).toBe(403)
    expect(getActuals).not.toHaveBeenCalled()
  })

  it('plannerBreakout loads hierarchy nodes for the effective org', async () => {
    const { res, bag } = makeRes()
    await controller.plannerBreakout(
      makeReq(principal, { query: { horizon: 'T12' } }),
      res,
      vi.fn(),
    )

    expect(getBreakout).toHaveBeenCalledOnce()
    expect(getBreakout).toHaveBeenCalledWith(10, 'T12', null, expect.any(Date), 10, {
      operatorGrant: false,
    })
    expect(bag.body).toMatchObject({
      actualsHorizon: 'T12',
      nodes: [],
    })
  })

  it('plannerBreakout passes granted location ids from non-clinical scope', async () => {
    const unitPrincipal = testPrincipal({
      userId: 1,
      orgId: 10,
      nonclinicalScope: {
        kind: 'units',
        operatingUnitIds: [7],
        operatingUnitSlugs: ['waterloo'],
        locationIds: [101, 102],
      },
    })
    const { res } = makeRes()
    await controller.plannerBreakout(
      makeReq(unitPrincipal, { query: { horizon: 'T12' } }),
      res,
      vi.fn(),
    )
    expect(getBreakout).toHaveBeenCalledWith(10, 'T12', [101, 102], expect.any(Date), 10, {
      operatorGrant: false,
    })
  })

  it('plannerBreakout 403 when the caller has no non-clinical grant', async () => {
    const nonePrincipal = testPrincipal({
      userId: 1,
      orgId: 10,
      nonclinicalScope: { kind: 'none' },
    })
    const { res, bag } = makeRes()
    await controller.plannerBreakout(
      makeReq(nonePrincipal, { query: { horizon: 'T12' } }),
      res,
      vi.fn(),
    )
    expect(bag.status).toBe(403)
    expect(getBreakout).not.toHaveBeenCalled()
  })

  it('plannerSimulate does not call getActuals', () => {
    const { res, bag } = makeRes()
    controller.plannerSimulate(
      makeReq(principal, {
        body: {
          base: DEFAULT_INPUTS,
          projectionMonths: 36,
          includeSensitivity: false,
          baseThroughputSource: 'demand',
        },
      }),
      res,
      vi.fn(),
    )

    expect(getActuals).not.toHaveBeenCalled()
    expect(bag.body).toMatchObject({
      base: expect.objectContaining({ usedHoursResolved: expect.any(Number) }),
    })
  })
})
