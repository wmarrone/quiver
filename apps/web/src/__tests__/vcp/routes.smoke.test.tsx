import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { ShellSelector } from '@/shells/ShellSelector'
import VcpCalculatorRoute from '@/routes/vcp/index'
import VcpPlannerRoute from '@/routes/vcp/planner'
import VcpPlansRoute from '@/routes/vcp/plans'
import {
  ARCHIMEDES_LEVER_DEFINITIONS,
  ARCHIMEDES_LEVER_GROUPS,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
  type ArchimedesMetaResponse,
  type ArchimedesMonthPoint,
  type ArchimedesPlannerHydrateResponse,
  type ArchimedesPlannerSimulateResponse,
  type ArchimedesSimResult,
  type ArchimedesSimulateResponse,
} from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => ({
    data: {
      principal: {
        id: 1,
        slug: 'user-1',
        email: 'a@b.com',
        firstName: 'A',
        lastName: 'B',
        orgId: 10,
        orgSlug: 'practice',
        orgType: 2,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: true,
        homeUserId: 1,
        homeOrgId: 10,
        homeOrgType: 2,
        homeIsAdmin: true,
      },
      impersonation: null,
    },
    isLoading: false,
    isError: false,
  }),
}))

vi.mock('@/hooks/useMyOrgs', () => ({
  useMyOrgsQuery: () => ({ data: { orgs: [] }, isLoading: false, isError: false }),
  useSetActiveOrgMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: () => ({
    data: {
      features: ['vcp.calculator', 'vcp.planner'],
    },
    isLoading: false,
    isError: false,
  }),
}))

const DEFAULT_INPUTS: ArchimedesInputs = {
  availNew: 25,
  availableHours: 160,
  usedHours: 120,
  closeRate: 55,
  atp: 4800,
  repurchaseRate: 1.2,
  declineRate: 10,
  timeNewHelped: 180,
  timeNewNotHelped: 60,
  timeOnExisting: 45,
  activeDatabase: 1000,
  declineIsAnnual: true,
  tpaEnabled: true,
  tpaNew: 12,
  tpaCloseRate: 80,
  tpaFitFee: 650,
  tpaAddlRevenue: 150,
  tpaTimeHelped: 120,
}

const DEFAULT_DIFFICULTY: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5> = {
  availNew: 1,
  availableHours: 4,
  closeRate: 5,
  atp: 3,
  tpaNew: 2,
  tpaCloseRate: 5,
  tpaFitFee: 4,
  tpaAddlRevenue: 3,
  tpaTimeHelped: 2,
  repurchaseRate: 4,
  declineRate: 3,
  timeNewHelped: 3,
  timeNewNotHelped: 2,
  timeOnExisting: 2,
  activeDatabase: 5,
}

function emptyMonth(month: number): ArchimedesMonthPoint {
  return {
    month,
    DB: 1000,
    revenue: 10000,
    cumRev: month * 10000,
    revPriv: 8000,
    revTpa: 2000,
    newBuyers: 10,
    fitsTpa: 5,
    buyersPriv: 8,
    repurchasers: 2,
    haidPriv: 9,
    haidTpa: 6,
    wasted: 0,
    wastedPriv: 0,
    wastedTpa: 0,
    util: 0.75,
  }
}

function minimalSim(horizon = 36): ArchimedesSimResult {
  return {
    series: Array.from({ length: horizon }, (_, i) => emptyMonth(i + 1)),
    cumRev: 360000,
    monthlyNow: 10000,
    annualNow: 120000,
    finalMonthly: 11000,
    finalAnnual: 132000,
    finalDB: 1100,
    utilNow: 0.75,
    finalUtil: 0.8,
    wastedNow: 0,
    totalWasted: 0,
    wastedPrivNow: 0,
    wastedTpaNow: 0,
    haidPrivNow: 0,
    haidTpaNow: 0,
    haidPrivFinal: 0,
    haidTpaFinal: 0,
    revPerHourNow: 75,
    tpaRevShareNow: 0.2,
    availNewResolved: 25,
    tpaNewResolved: 12,
    usedHoursResolved: 120,
  }
}

const META: ArchimedesMetaResponse = {
  levers: [...ARCHIMEDES_LEVER_DEFINITIONS],
  groups: ARCHIMEDES_LEVER_GROUPS,
  defaults: { ...DEFAULT_INPUTS },
  defaultDifficulty: { ...DEFAULT_DIFFICULTY },
  diffLabels: {
    1: 'Very easy',
    2: 'Easy',
    3: 'Moderate',
    4: 'Hard',
    5: 'Very hard',
  },
}

const SIM: ArchimedesSimulateResponse = {
  base: minimalSim(),
  maxUtilization: { ...minimalSim(), utilNow: 1, usedHoursResolved: 160 },
  scenarios: [],
  sensitivity: null,
  difficulty: { ...DEFAULT_DIFFICULTY },
}

const PLANNER_HYDRATE: ArchimedesPlannerHydrateResponse = {
  hydratedBase: { ...DEFAULT_INPUTS },
  pulledKeys: [],
  periodStart: '2025-07-01',
  periodEnd: '2026-06-30',
  practiceOrgCount: 1,
  actualsHorizon: 'T12',
  source: 'snapshot',
  calibration: { method: 'count', existingSeenRate: 1 },
}

const PLANNER_SIM: ArchimedesPlannerSimulateResponse = {
  ...SIM,
}

const archimedesMocks = vi.hoisted(() => ({
  getMeta: vi.fn(),
  simulate: vi.fn(),
  plannerHydrate: vi.fn(),
  plannerSimulate: vi.fn(),
  getPlannerActuals: vi.fn(),
}))

vi.mock('@/providers/ApiClientProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClientProviderModule>()
  return {
    ...actual,
    useApiClient: () => ({
      archimedes: {
        getMeta: archimedesMocks.getMeta,
        simulate: archimedesMocks.simulate,
        plannerHydrate: archimedesMocks.plannerHydrate,
        plannerSimulate: archimedesMocks.plannerSimulate,
      },
      vcp: {
        getPlannerActuals: archimedesMocks.getPlannerActuals,
        listPlans: vi.fn(async () => ({ plans: [] })),
      },
      opsScope: {
        listPractices: vi.fn(async () => ({
          practices: [],
          selfOrgId: 10,
          selfOrgSlug: 'practice',
          selfName: 'Practice',
          canOwnNetworkScope: false,
          operationalScopeOrgCount: 1,
        })),
      },
      assistantGrant: {
        get: vi.fn().mockResolvedValue({ enabled: false }),
        disconnect: vi.fn(),
      },
      auth: {
        logout: vi.fn(),
      },
    }),
  }
})

function renderAppAt(initialEntry: string) {
  archimedesMocks.getMeta.mockResolvedValue(META)
  archimedesMocks.simulate.mockResolvedValue(SIM)
  archimedesMocks.plannerHydrate.mockResolvedValue(PLANNER_HYDRATE)
  archimedesMocks.plannerSimulate.mockResolvedValue(PLANNER_SIM)
  archimedesMocks.getPlannerActuals.mockResolvedValue({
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
  })

  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route element={<ShellSelector />}>
              <Route path="/vcp" element={<VcpCalculatorRoute />} />
              <Route path="/vcp/planner" element={<VcpPlannerRoute />} />
              <Route path="/vcp/plans" element={<VcpPlansRoute />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('vcp routes smoke', () => {
  it('renders Archimedes VCP Calculator at /vcp', async () => {
    renderAppAt('/vcp')
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /^VCP Calculator$/i })).toBeInTheDocument()
    })
  })

  it('redirects /vcp/planner to the plans list', async () => {
    renderAppAt('/vcp/planner')
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Value Creation Plans/i })).toBeInTheDocument()
    })
  })
})
