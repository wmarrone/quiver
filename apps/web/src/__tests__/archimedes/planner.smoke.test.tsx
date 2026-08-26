import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { ArchimedesPlannerView } from '@/components/vcp/ArchimedesPlannerView'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import {
  ARCHIMEDES_LEVER_DEFINITIONS,
  ARCHIMEDES_LEVER_GROUPS,
  emptyVcpPlannerFacts,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
  type ArchimedesMetaResponse,
  type ArchimedesMonthPoint,
  type ArchimedesPlannerBreakoutResponse,
  type ArchimedesPlannerHydrateResponse,
  type ArchimedesPlannerSimulateResponse,
  type ArchimedesPulledKey,
  type ArchimedesSimResult,
  type VcpPlannerActualsResponse,
} from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

const PULLED_KEYS: ArchimedesPulledKey[] = [
  'availNew',
  'availableHours',
  'usedHours',
  'closeRate',
  'atp',
  'activeDatabase',
]

const PLANNER_HYDRATE: ArchimedesPlannerHydrateResponse = {
  hydratedBase: HYDRATED,
  pulledKeys: PULLED_KEYS,
  periodStart: '2025-07-01',
  periodEnd: '2026-06-30',
  practiceOrgCount: 2,
  actualsHorizon: 'T12',
  source: 'snapshot',
  calibration: { method: 'residual', existingSeenRate: 0.4 },
}

const PLANNER_SIM: ArchimedesPlannerSimulateResponse = {
  base: minimalSim(),
  maxUtilization: {
    ...minimalSim(),
    utilNow: 1,
    finalUtil: 1,
    usedHoursResolved: 140,
    availNewResolved: 18,
    tpaNewResolved: 5,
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
  activeDatabaseMonthlySeries: [
    { periodStart: '2026-05-01', periodEnd: '2026-05-31', count: 1480 },
    { periodStart: '2026-06-01', periodEnd: '2026-06-30', count: 1500 },
  ],
  activeDatabaseDeclineRateActual: null,
  activeDatabaseDeclineMonthlySeries: null,
  hoursAvailableActual: 1680,
  hoursAvailableMonthlySeries: [
    { periodStart: '2026-05-01', periodEnd: '2026-05-31', hours: 140 },
    { periodStart: '2026-06-01', periodEnd: '2026-06-30', hours: 140 },
  ],
  usedProviderHoursActual: 1260,
  usedProviderHoursMonthlySeries: [
    { periodStart: '2026-05-01', periodEnd: '2026-05-31', hours: 105 },
    { periodStart: '2026-06-01', periodEnd: '2026-06-30', hours: 105 },
  ],
  utilizationActual: 75,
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

const PLANNER_BREAKOUT_SINGLE_SITE: ArchimedesPlannerBreakoutResponse = {
  nodes: [
    {
      id: 'root',
      kind: 'root',
      name: 'Total',
      parentId: null,
      slug: null,
      locationCount: 1,
      hydratedBase: HYDRATED,
      pulledKeys: PULLED_KEYS,
      calibration: { method: 'residual', existingSeenRate: 0.4 },
    },
    {
      id: 'loc:main',
      kind: 'location',
      name: 'Main',
      parentId: 'practice:alpha',
      slug: 'main',
      locationCount: 1,
      hydratedBase: HYDRATED,
      pulledKeys: PULLED_KEYS,
      calibration: { method: 'residual', existingSeenRate: 0.4 },
    },
  ],
  periodStart: '2025-07-01',
  periodEnd: '2026-06-30',
  practiceOrgCount: 2,
  actualsHorizon: 'T12',
  source: 'snapshot',
}

const PLANNER_BREAKOUT_MULTI_SITE: ArchimedesPlannerBreakoutResponse = {
  ...PLANNER_BREAKOUT_SINGLE_SITE,
  nodes: [
    PLANNER_BREAKOUT_SINGLE_SITE.nodes[0]!,
    {
      id: 'practice:alpha',
      kind: 'practice',
      name: 'Practice Alpha',
      parentId: 'root',
      slug: 'alpha-practice',
      locationCount: 2,
      hydratedBase: HYDRATED,
      pulledKeys: PULLED_KEYS,
      calibration: { method: 'residual', existingSeenRate: 0.4 },
    },
    {
      ...PLANNER_BREAKOUT_SINGLE_SITE.nodes[1]!,
      id: 'loc:alpha',
      name: 'Alpha',
      slug: 'alpha',
      parentId: 'practice:alpha',
    },
    {
      ...PLANNER_BREAKOUT_SINGLE_SITE.nodes[1]!,
      id: 'loc:beta',
      name: 'Beta',
      slug: 'beta',
      parentId: 'practice:alpha',
    },
  ],
}

const archimedesMocks = vi.hoisted(() => ({
  getMeta: vi.fn(),
  simulate: vi.fn(),
  plannerHydrate: vi.fn(),
  plannerBreakout: vi.fn(),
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
        plannerBreakout: archimedesMocks.plannerBreakout,
        plannerSimulate: archimedesMocks.plannerSimulate,
      },
      vcp: {
        getPlannerActuals: archimedesMocks.getPlannerActuals,
      },
    }),
  }
})

function renderPlanner(opts?: { breakout?: ArchimedesPlannerBreakoutResponse }) {
  archimedesMocks.getMeta.mockClear()
  archimedesMocks.plannerHydrate.mockClear()
  archimedesMocks.plannerBreakout.mockClear()
  archimedesMocks.plannerSimulate.mockClear()
  archimedesMocks.getPlannerActuals.mockClear()

  archimedesMocks.getMeta.mockResolvedValue(META)
  archimedesMocks.plannerHydrate.mockResolvedValue(PLANNER_HYDRATE)
  archimedesMocks.plannerBreakout.mockResolvedValue(
    opts?.breakout ?? PLANNER_BREAKOUT_SINGLE_SITE,
  )
  archimedesMocks.plannerSimulate.mockImplementation(
    (body: {
      entries?: Array<{ id: string }>
      scenarios?: unknown[]
    }) => {
      if (body.entries != null && body.entries.length > 0) {
        return Promise.resolve({
          base: minimalSim(),
          entries: body.entries.map((entry) => ({
            id: entry.id,
            sim: minimalSim(),
          })),
          scenarios: [],
          difficulty: { ...DEFAULT_DIFFICULTY },
        })
      }
      return Promise.resolve(PLANNER_SIM)
    },
  )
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
  // Each interaction here crosses the 300ms simulate debounce plus network-mock
  // round trips; under CI load several chained interactions can exceed vitest's
  // 5s default. Raise it for this whole file rather than per-test.
  vi.setConfig({ testTimeout: 15_000 })

  /** Simulate is debounced 300ms after meta+hydrate; wait on painted Results, not mock call order. */
  async function waitForResultsCards() {
    expect(
      await screen.findByText(/Cumulative revenue · 36 mo/i, undefined, { timeout: 5_000 }),
    ).toBeInTheDocument()
  }

  it('renders compare matrix and system dock rows', async () => {
    renderPlanner()

    await waitFor(() => {
      expect(archimedesMocks.plannerHydrate).toHaveBeenCalled()
    })

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /VCP Planner/i })).toBeInTheDocument()
    })
    expect(screen.getByText(/2025-07-01 → 2026-06-30 · 2 practice orgs/i)).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })
    expect(screen.getAllByText('Current Actuals').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Max Utilization').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('Current Numbers')).not.toBeInTheDocument()
    expect(screen.getByText('Lever impact by scenario')).toBeInTheDocument()
    await waitForResultsCards()
    expect(screen.getByLabelText('Projection horizon')).toBeInTheDocument()
    expect(screen.getByText('Planning metrics')).toBeInTheDocument()
    expect(screen.queryByText('Compare all tabs')).not.toBeInTheDocument()
    expect(screen.queryByText('Top levers')).not.toBeInTheDocument()

    // Current Actuals: measured levers locked; unmeasured (e.g. TPA fit rate) stay editable.
    expect(screen.getByLabelText(/Close rate for Current Actuals/i)).toHaveTextContent('48')
    expect(screen.getByLabelText(/Avg transaction price for Current Actuals/i)).toHaveTextContent(
      '3200',
    )
    expect(
      screen.queryByRole('spinbutton', { name: /Close rate for Current Actuals/i }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('spinbutton', { name: /TPA fit rate for Current Actuals/i }),
    ).toBeInTheDocument()

    // Max Utilization shows scaled opportunity counts from the sim result.
    expect(
      screen.getByLabelText(/New private-pay opportunities for Max Utilization/i),
    ).toHaveTextContent('18')

    expect(
      screen.getByRole('button', {
        name: /New scenario from Current Actuals with Close rate improved by 10%/i,
      }),
    ).toBeEnabled()
  })

  it('opens trend dialogs from Results cards and scenario dock headers', async () => {
    const user = userEvent.setup()
    renderPlanner()

    await waitForResultsCards()

    // Revenue: Results cumulative card only. Hours / new patients / DB: Results + dock.
    expect(screen.getAllByRole('button', { name: 'View revenue trend' })).toHaveLength(1)
    expect(
      screen.getAllByRole('button', { name: 'View available hours trend' }).length,
    ).toBeGreaterThanOrEqual(2)
    expect(
      screen.getAllByRole('button', { name: 'View new patient trend' }).length,
    ).toBeGreaterThanOrEqual(2)
    expect(
      screen.getAllByRole('button', { name: 'View active database trend' }).length,
    ).toBeGreaterThanOrEqual(2)
    expect(
      screen.queryByRole('button', { name: 'View repurchase opportunity trend' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'View decline rate trend' }),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'View revenue trend' }))
    expect(await screen.findByRole('heading', { name: 'Revenue trend' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Revenue trend' })).not.toBeInTheDocument()
    })

    await user.click(screen.getAllByRole('button', { name: 'View available hours trend' })[0]!)
    expect(
      await screen.findByRole('heading', { name: 'Available hours trend' }),
    ).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: 'Available hours trend' }),
      ).not.toBeInTheDocument()
    })

    await user.click(screen.getAllByRole('button', { name: 'View active database trend' })[0]!)
    expect(
      await screen.findByRole('heading', { name: 'Active database trend' }),
    ).toBeInTheDocument()
  })

  it('selects Max Utilization in the dock and unlocks levers on scenarios', async () => {
    const user = userEvent.setup()
    renderPlanner()

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })

    expect(screen.getByLabelText(/Provider hours used for Max Utilization/i)).toHaveTextContent(
      '140',
    )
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

  it('creates a scenario from a Current Actuals lever cell', async () => {
    const user = userEvent.setup()
    renderPlanner()

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /New scenario from Current Actuals with Close rate improved by 10%/i,
        }),
      ).toBeEnabled()
    })

    await user.click(
      screen.getByRole('button', {
        name: /New scenario from Current Actuals with Close rate improved by 10%/i,
      }),
    )
    await waitFor(() => {
      expect(screen.getByText(/Close rate \+10%/i)).toBeInTheDocument()
    })
  })

  it('does not refetch simulate when renaming a scenario', async () => {
    const user = userEvent.setup()
    renderPlanner()

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: /\+ Add scenario/i }))
    await waitFor(() => {
      expect(screen.getByText('Scenario 1')).toBeInTheDocument()
    })
    await waitFor(() => expect(archimedesMocks.plannerSimulate).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 400))
    const callsBefore = archimedesMocks.plannerSimulate.mock.calls.length

    await user.click(screen.getByRole('button', { name: /Rename Scenario 1/i }))
    const nameInput = screen.getByLabelText('Scenario name')
    await user.clear(nameInput)
    await user.type(nameInput, 'Renamed')
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(screen.getByText('Renamed')).toBeInTheDocument()
    })
    // Debounce window — rename must not mint a new simulate request.
    await new Promise((r) => setTimeout(r, 400))
    expect(archimedesMocks.plannerSimulate.mock.calls.length).toBe(callsBefore)
  })

  it('does not refetch simulate when changing scenario color', async () => {
    const user = userEvent.setup()
    renderPlanner()

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: /\+ Add scenario/i }))
    await waitFor(() => {
      expect(screen.getByText('Scenario 1')).toBeInTheDocument()
    })
    await waitFor(() => expect(archimedesMocks.plannerSimulate).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 400))
    const callsBefore = archimedesMocks.plannerSimulate.mock.calls.length

    await user.click(screen.getByRole('button', { name: /Change color for Scenario 1/i }))
    await user.click(screen.getByRole('option', { name: 'oklch(0.55 0.14 250)' }))

    await new Promise((r) => setTimeout(r, 400))
    expect(archimedesMocks.plannerSimulate.mock.calls.length).toBe(callsBefore)
  })

  it('forking a lever leaves another scenario throughputSource untouched', async () => {
    const user = userEvent.setup()
    renderPlanner()

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /\+ Add scenario/i }))
    await waitFor(() => {
      expect(screen.getByText('Scenario 1')).toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: /\+ Add scenario/i }))
    await waitFor(() => {
      expect(screen.getByText('Scenario 2')).toBeInTheDocument()
    })

    // Clear before the hours edit so waitFor below cannot pass on an earlier call.
    archimedesMocks.plannerSimulate.mockClear()
    const hoursInput = screen.getByRole('spinbutton', {
      name: /Provider hours used for Scenario 1/i,
    })
    fireEvent.change(hoursInput, { target: { value: '106' } })

    await waitFor(() => expect(archimedesMocks.plannerSimulate).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 400))
    archimedesMocks.plannerSimulate.mockClear()

    const forkCloseRate = await screen.findByRole('button', {
      name: /New scenario from Current Actuals with Close rate improved by 10%/i,
    })
    await user.click(forkCloseRate)
    await waitFor(() => {
      expect(screen.getByText(/Close rate \+10%/i)).toBeInTheDocument()
    })

    await waitFor(() => {
      expect(archimedesMocks.plannerSimulate).toHaveBeenCalled()
      const body = archimedesMocks.plannerSimulate.mock.calls.at(-1)?.[0] as {
        scenarios?: Array<{
          throughputSource?: string
          vals?: { usedHours?: number }
        }>
      }
      const hoursScenarios = body.scenarios?.filter((s) => s.throughputSource === 'hours') ?? []
      const demandScenarios = body.scenarios?.filter((s) => s.throughputSource === 'demand') ?? []
      expect(hoursScenarios).toHaveLength(1)
      expect(hoursScenarios[0]?.vals?.usedHours).toBe(106)
      expect(demandScenarios.length).toBeGreaterThanOrEqual(2)
    })
  })

  it('shows the hierarchy breakout by default when multiple locations are in scope', async () => {
    renderPlanner({ breakout: PLANNER_BREAKOUT_MULTI_SITE })

    expect(await screen.findByRole('heading', { name: /Plan breakout/i })).toBeInTheDocument()
    expect(await screen.findByText('Alpha')).toBeInTheDocument()
    expect(await screen.findByText('Beta')).toBeInTheDocument()
    expect(screen.queryByText('Compare scenarios')).not.toBeInTheDocument()
    expect(archimedesMocks.plannerHydrate).not.toHaveBeenCalled()
  })

  it('switches from breakout to the flat scenario workspace', async () => {
    const user = userEvent.setup()
    renderPlanner({ breakout: PLANNER_BREAKOUT_MULTI_SITE })

    await screen.findByRole('heading', { name: /Plan breakout/i })
    await user.click(screen.getByRole('button', { name: /Scenario workspace/i }))

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })
    expect(archimedesMocks.plannerHydrate).toHaveBeenCalled()
  })

  it('drills into a breakout node and opens the flat workspace for that slice', async () => {
    const user = userEvent.setup()
    renderPlanner({ breakout: PLANNER_BREAKOUT_MULTI_SITE })

    await screen.findByText('Alpha')
    await user.click(screen.getByRole('button', { name: /Drill into Alpha/i }))

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })
    expect(screen.getByText(/· Alpha/i)).toBeInTheDocument()
    expect(archimedesMocks.plannerHydrate).not.toHaveBeenCalled()
  })

  it('adds a max-utilization child row from the breakout tree action', async () => {
    const user = userEvent.setup()
    renderPlanner({ breakout: PLANNER_BREAKOUT_MULTI_SITE })

    const alphaLabel = await screen.findByText('Alpha')
    const alphaRow = alphaLabel.closest('tr')
    expect(alphaRow).not.toBeNull()
    await user.click(
      within(alphaRow as HTMLElement).getByRole('button', { name: 'Show max utilization' }),
    )

    expect(await screen.findByText('Max utilization')).toBeInTheDocument()
    await waitFor(
      () => {
        const body = archimedesMocks.plannerSimulate.mock.calls.at(-1)?.[0] as {
          includeMaxUtilization?: boolean
          entries?: Array<{ id: string; throughputSource: string }>
        }
        expect(body.includeMaxUtilization).toBe(false)
        expect(
          body.entries?.some((e) => e.id === 'loc:alpha:max' && e.throughputSource === 'hours'),
        ).toBe(true)
      },
      { timeout: 5_000 },
    )
  })
})
