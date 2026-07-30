import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { ArchimedesPlannerView } from '@/components/archimedes/ArchimedesPlannerView'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import {
  ARCHIMEDES_LEVER_DEFINITIONS,
  ARCHIMEDES_LEVER_GROUPS,
  emptyVcpPlannerFacts,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
  type ArchimedesMetaResponse,
  type ArchimedesMonthPoint,
  type ArchimedesPlannerSimulateResponse,
  type ArchimedesSimResult,
  type VcpPlannerActualsResponse,
} from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'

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

const HYDRATED: ArchimedesInputs = {
  ...DEFAULT_INPUTS,
  availNew: 10,
  availableHours: 140,
  usedHours: 105,
  closeRate: 48,
  atp: 3200,
  activeDatabase: 1500,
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

const DIFF_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Very easy',
  2: 'Easy',
  3: 'Moderate',
  4: 'Hard',
  5: 'Very hard',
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
    availNewResolved: 10,
    tpaNewResolved: 0,
    usedHoursResolved: 105,
  }
}

const META: ArchimedesMetaResponse = {
  levers: [...ARCHIMEDES_LEVER_DEFINITIONS],
  groups: ARCHIMEDES_LEVER_GROUPS,
  defaults: { ...DEFAULT_INPUTS },
  defaultDifficulty: { ...DEFAULT_DIFFICULTY },
  diffLabels: { ...DIFF_LABELS },
}

const PULLED_KEYS: ArchimedesLeverKey[] = [
  'availNew',
  'availableHours',
  'closeRate',
  'atp',
  'activeDatabase',
]

const PLANNER_SIM: ArchimedesPlannerSimulateResponse = {
  base: minimalSim(),
  maxUtilization: {
    ...minimalSim(),
    utilNow: 1,
    finalUtil: 1,
    usedHoursResolved: 140,
    availNewResolved: 18,
  },
  scenarios: [],
  sensitivity: {
    raw: [
      {
        key: 'closeRate',
        label: 'Close rate',
        impact: 50000,
        adjusted: 10000,
        diff: 5,
      },
    ],
    adjusted: [
      {
        key: 'closeRate',
        label: 'Close rate',
        impact: 50000,
        adjusted: 10000,
        diff: 5,
      },
    ],
    tornadoPct: 10,
  },
  difficulty: { ...DEFAULT_DIFFICULTY },
  hydratedBase: HYDRATED,
  pulledKeys: PULLED_KEYS,
  periodStart: '2025-07-01',
  periodEnd: '2026-06-30',
  practiceOrgCount: 2,
  actualsHorizon: 'T12',
}

const MOCK_ACTUALS: VcpPlannerActualsResponse = {
  horizon: 'T12',
  computedAt: '2026-07-16T00:00:00.000Z',
  periodStart: '2025-07-01',
  periodEnd: '2026-06-30',
  practiceOrgCount: 2,
  practiceOrgSlugs: ['a', 'b'],
  revenueCents: 12000000,
  revenueActual: 120000,
  revenueMonthlySeries: [
    {
      periodStart: '2026-05-01',
      periodEnd: '2026-05-31',
      revenueCents: 1000000,
      revenue: 10000,
    },
    {
      periodStart: '2026-06-01',
      periodEnd: '2026-06-30',
      revenueCents: 1000000,
      revenue: 10000,
    },
  ],
  totalUnitCountActual: 200,
  tpaUnitCountActual: 40,
  tpaUnitPercentActual: 20,
  averageTransactionPriceActual: 3200,
  privateAverageTransactionPriceActual: 4100,
  tpaFitFeeActual: 700,
  tpaAddlRevenueActual: 125,
  activeDatabaseCountActual: 1500,
  activeDatabaseMonthlySeries: null,
  activeDatabaseDeclineRateActual: null,
  activeDatabaseDeclineMonthlySeries: null,
  hoursAvailableActual: 1680,
  hoursAvailableMonthlySeries: [
    { periodStart: '2026-05-01', periodEnd: '2026-05-31', hours: 140 },
    { periodStart: '2026-06-01', periodEnd: '2026-06-30', hours: 140 },
  ],
  usedProviderHoursActual: 1260,
  utilizationActual: 75,
  revenuePerHourActual: null,
  patientOppScheduledCountActual: null,
  patientOppScheduledMonthlySeries: null,
  patientOpportunityCountActual: null,
  patientOpportunityMonthlySeries: null,
  patientOppCompletedRateActual: null,
  closeRateActual: 48,
  newPatientTpaCountActual: null,
  newPatientPrivateCountActual: null,
  bookedTpaSoldPrivateCountActual: null,
  bookedPrivateSoldTpaCountActual: null,
  tpaCloseRateActual: null,
  newPatientChannelMonthlySeries: [
    { periodStart: '2026-05-01', periodEnd: '2026-05-31', privateCount: 7, tpaCount: 3 },
    { periodStart: '2026-06-01', periodEnd: '2026-06-30', privateCount: 8, tpaCount: 2 },
  ],
  repurchaseRateActual: null,
  patientTestedNotSoldCountActual: null,
  facts: {
    ...emptyVcpPlannerFacts(),
    newPatientCount: 120,
    newPatientCohortMonthlySeries: [
      { periodStart: '2026-05-01', periodEnd: '2026-05-31', count: 10 },
      { periodStart: '2026-06-01', periodEnd: '2026-06-30', count: 10 },
    ],
  },
  minutesSpentExistingActual: null,
  existingPatientsSeenActual: null,
  minutesSpentNewHelpedActual: null,
  minutesSpentNewNotHelpedActual: null,
  minutesSpentTpaHelpedActual: null,
}

const archimedesMocks = vi.hoisted(() => ({
  getMeta: vi.fn(),
  simulate: vi.fn(),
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
        plannerSimulate: archimedesMocks.plannerSimulate,
      },
      vcp: {
        getPlannerActuals: archimedesMocks.getPlannerActuals,
      },
    }),
  }
})

function renderPlanner() {
  archimedesMocks.getMeta.mockResolvedValue(META)
  archimedesMocks.plannerSimulate.mockResolvedValue(PLANNER_SIM)
  archimedesMocks.getPlannerActuals.mockResolvedValue(MOCK_ACTUALS)

  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ArchimedesPlannerView />
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('Archimedes planner smoke', () => {
  it('renders compare matrix and system dock rows', async () => {
    renderPlanner()

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /VCP Planner/i })).toBeInTheDocument()
    })
    expect(screen.getByText(/2025-07-01 → 2026-06-30 · 2 practice orgs/i)).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })
    expect(screen.getAllByText('Current Actuals').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Max Utilization').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Current Numbers').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Lever impact by scenario')).toBeInTheDocument()
    expect(screen.getByText(/Cumulative revenue · 36 mo/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Projection horizon')).toBeInTheDocument()
    expect(screen.queryByText(/Revenue right now/i)).not.toBeInTheDocument()
    expect(screen.queryByText('Compare all tabs')).not.toBeInTheDocument()
    expect(screen.queryByText('Top levers')).not.toBeInTheDocument()

    // Actuals row: measured levers shown read-only; unmeasured show —
    expect(screen.getByLabelText(/Close rate for Current Actuals/i)).toHaveTextContent('48')
    expect(screen.getByLabelText(/Avg transaction price for Current Actuals/i)).toHaveTextContent(
      '3200',
    )
    // TPA fit rate not pulled → unavailable dash in Actuals row (multiple — cells exist)
    expect(
      screen.queryByRole('spinbutton', { name: /Close rate for Current Actuals/i }),
    ).not.toBeInTheDocument()

    // New scenario from lever is always available (Actuals/Max fall back to Baseline)
    expect(screen.getByRole('button', { name: /New scenario from Close rate/i })).toBeEnabled()
  })

  it('selects Max Utilization in the dock and unlocks levers on scenarios', async () => {
    const user = userEvent.setup()
    renderPlanner()

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })

    // Compare rows are no longer selectable — click Max Utilization in the dock
    const maxDock = screen.getByLabelText(/Provider hours used for Max Utilization/i)
    await user.click(maxDock.closest('tr') ?? maxDock)

    await waitFor(() => {
      expect(screen.getByLabelText(/Provider hours used for Max Utilization/i)).toHaveTextContent(
        '140',
      )
    })
    expect(
      screen.queryByRole('spinbutton', { name: /Provider hours used for Max Utilization/i }),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /\+ Add scenario/i }))
    await waitFor(() => {
      expect(screen.getByText('Scenario 1')).toBeInTheDocument()
    })

    expect(
      screen.getByRole('spinbutton', { name: /New private-pay opportunities for Scenario 1/i }),
    ).not.toBeDisabled()
    expect(
      screen.getByRole('spinbutton', { name: /Provider hours used for Scenario 1/i }),
    ).not.toBeDisabled()
    expect(
      screen.getByRole('checkbox', { name: /See TPA patients for Scenario 1/i }),
    ).toBeInTheDocument()
  })

  it('creates a scenario from a lever (always enabled)', async () => {
    const user = userEvent.setup()
    renderPlanner()

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /New scenario from Close rate/i })).toBeEnabled()
    })

    await user.click(screen.getByRole('button', { name: /New scenario from Close rate/i }))
    await waitFor(() => {
      expect(screen.getByText(/Close rate \+10%/i)).toBeInTheDocument()
    })
  })
})
