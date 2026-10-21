import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { ArchimedesCalculatorView } from '@/components/vcp/ArchimedesCalculatorView'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import {
  ARCHIMEDES_LEVER_DEFINITIONS,
  ARCHIMEDES_LEVER_GROUPS,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
  type ArchimedesMetaResponse,
  type ArchimedesMonthPoint,
  type ArchimedesSensitivityBundle,
  type ArchimedesSimResult,
  type ArchimedesSimulateResponse,
} from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Outlet, Route, Routes, useNavigate } from 'react-router-dom'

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
    availNewResolved: 25,
    tpaNewResolved: 12,
    usedHoursResolved: 120,
  }
}

const CLOSE_SENSITIVITY: ArchimedesSensitivityBundle = {
  raw: [
    {
      key: 'closeRate',
      label: 'Close rate',
      impact: 50000,
      adjusted: 10000,
      diff: 5,
    },
    {
      key: 'availNew',
      label: 'New private-pay opportunities',
      impact: 40000,
      adjusted: 40000,
      diff: 1,
    },
  ],
  adjusted: [
    {
      key: 'availNew',
      label: 'New private-pay opportunities',
      impact: 40000,
      adjusted: 40000,
      diff: 1,
    },
    {
      key: 'closeRate',
      label: 'Close rate',
      impact: 50000,
      adjusted: 10000,
      diff: 5,
    },
  ],
  tornadoPct: 10,
}

const META: ArchimedesMetaResponse = {
  levers: [...ARCHIMEDES_LEVER_DEFINITIONS],
  groups: ARCHIMEDES_LEVER_GROUPS,
  defaults: { ...DEFAULT_INPUTS },
  defaultDifficulty: { ...DEFAULT_DIFFICULTY },
  diffLabels: { ...DIFF_LABELS },
}

const SIM: ArchimedesSimulateResponse = {
  base: minimalSim(),
  maxUtilization: { ...minimalSim(), utilNow: 1, usedHoursResolved: 160 },
  scenarios: [],
  sensitivity: CLOSE_SENSITIVITY,
  difficulty: { ...DEFAULT_DIFFICULTY },
}

type SimulateBody = {
  horizon?: number
  throughputSource?: string
  scenarios?: Array<{
    id: string
    name?: string
    color?: string
    vals: Record<string, number>
    throughputSource?: string
  }>
}

function lastSimulateBody(): SimulateBody {
  return archimedesMocks.simulate.mock.calls.at(-1)?.[0] as SimulateBody
}

function expectSimulatePayloadOmitsDisplayChrome(body: SimulateBody) {
  for (const scenario of body.scenarios ?? []) {
    expect(scenario).not.toHaveProperty('name')
    expect(scenario).not.toHaveProperty('color')
  }
}

async function waitForSimulateDebounce() {
  await new Promise((r) => setTimeout(r, 400))
}

const accessMocks = vi.hoisted(() => ({
  features: ['vcp.calculator'] as string[],
  nonclinicalScopeKind: 'unrestricted' as 'unrestricted' | 'none' | 'units' | undefined,
}))

const archimedesMocks = vi.hoisted(() => ({
  getMeta: vi.fn(),
  simulate: vi.fn(),
  getPlan: vi.fn(),
  getPlannerActuals: vi.fn(),
  listPractices: vi.fn(),
}))

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: () => ({
    data: { features: accessMocks.features },
    isLoading: false,
    isError: false,
  }),
}))

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => ({
    data: {
      principal: { nonclinicalScopeKind: accessMocks.nonclinicalScopeKind },
      impersonation: null,
    },
    isLoading: false,
    isError: false,
  }),
}))

vi.mock('@/providers/ApiClientProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClientProviderModule>()
  return {
    ...actual,
    useApiClient: () => ({
      archimedes: {
        getMeta: archimedesMocks.getMeta,
        simulate: archimedesMocks.simulate,
      },
      vcp: {
        getPlan: archimedesMocks.getPlan,
        getPlannerActuals: archimedesMocks.getPlannerActuals,
      },
      opsScope: {
        listPractices: archimedesMocks.listPractices,
      },
    }),
  }
})

function fromActualsUnit(
  bind:
    | { kind: 'location'; locationId: number; locationName: string }
    | { kind: 'operating_unit'; operatingUnitSlug: string; operatingUnitName: string }
    | { kind: 'unattributed' },
) {
  const location =
    bind.kind === 'location'
      ? {
          locationId: bind.locationId,
          locationSlug: 'main-clinic',
          locationName: bind.locationName,
          unattributed: false,
          scopeKey: `loc:${bind.locationId}`,
        }
      : {
          locationId: null,
          locationSlug: null,
          locationName: null,
          unattributed: bind.kind === 'unattributed',
          scopeKey: bind.kind === 'unattributed' ? 'unattributed' : null,
        }
  const operatingUnit =
    bind.kind === 'operating_unit'
      ? {
          operatingUnitId: 7,
          operatingUnitSlug: bind.operatingUnitSlug,
          operatingUnitName: bind.operatingUnitName,
        }
      : {
          operatingUnitId: null,
          operatingUnitSlug: null,
          operatingUnitName: null,
        }
  return {
    slug: 'clinic',
    label: bind.kind === 'location' ? bind.locationName : 'Site',
    groupSlug: null,
    targetOrgId: 1,
    targetOrgSlug: 'practice-a',
    targetOrgName: 'Practice A',
    ...location,
    ...operatingUnit,
    model: { base: { ...DEFAULT_INPUTS } },
    sortOrder: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

function mockFromActualsPlan(
  unit: ReturnType<typeof fromActualsUnit>,
  scope: {
    kind: 'location' | 'operating_unit'
    locationId?: number
    locationCount: number
    excludesUnattributed: boolean
  },
) {
  archimedesMocks.listPractices.mockResolvedValue({
    practices: [],
    operationalScopeOrgCount: 1,
  })
  archimedesMocks.getPlan.mockResolvedValue({
    slug: 'plan_actuals',
    name: 'From actuals',
    status: 'draft',
    kind: 'planner',
    startDate: '2026-07-01',
    endDate: null,
    projectionMonths: 36,
    publishedRevisionNumber: null,
    draftRevisionNumber: null,
    defaultModel: null,
    notes: null,
    groups: [],
    units: [unit],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  })
  archimedesMocks.getPlannerActuals.mockResolvedValue({
    horizon: 'T12',
    computedAt: '2026-07-01T00:00:00.000Z',
    periodStart: '2025-07-01',
    periodEnd: '2026-06-30',
    practiceOrgCount: 1,
    practiceOrgSlugs: ['practice-a'],
    scope,
    revenueMonthlySeries: [
      {
        periodStart: '2025-07-01',
        periodEnd: '2025-07-31',
        revenueCents: 10_000,
        revenue: 100,
      },
    ],
    facts: {
      newPatientCohortMonthlySeries: null,
      repurchaseCohortMonthlySeries: null,
    },
  })
}

function renderCalculator(initialEntry = '/vcp') {
  archimedesMocks.getMeta.mockResolvedValue(META)
  archimedesMocks.simulate.mockResolvedValue(SIM)

  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <ArchimedesCalculatorView />
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

function planWithUnit(opts: { slug: string; name: string; unitSlug: string; label: string }) {
  return {
    slug: opts.slug,
    name: opts.name,
    status: 'draft' as const,
    kind: 'planner' as const,
    startDate: '2026-07-01',
    endDate: null,
    projectionMonths: 36 as const,
    publishedRevisionNumber: null,
    draftRevisionNumber: null,
    defaultModel: null,
    notes: null,
    groups: [],
    units: [
      {
        slug: opts.unitSlug,
        label: opts.label,
        groupSlug: null,
        targetOrgId: null,
        targetOrgSlug: null,
        targetOrgName: null,
        locationId: null,
        locationSlug: null,
        locationName: null,
        operatingUnitId: null,
        operatingUnitSlug: null,
        operatingUnitName: null,
        unattributed: false,
        scopeKey: null,
        model: { base: { ...DEFAULT_INPUTS } },
        sortOrder: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

function UnitRouteSwitch() {
  const navigate = useNavigate()
  return (
    <>
      <button type="button" onClick={() => navigate('/vcp/plans/plan_b/units/other')}>
        Open other site
      </button>
      <Outlet />
    </>
  )
}

function renderUnitRoute(unitSlug: string) {
  archimedesMocks.getMeta.mockResolvedValue(META)
  archimedesMocks.simulate.mockResolvedValue(SIM)
  archimedesMocks.listPractices.mockResolvedValue({
    practices: [],
    operationalScopeOrgCount: 0,
  })

  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/vcp/plans/plan_actuals/units/${unitSlug}`]}>
          <Routes>
            <Route path="/vcp/plans/:slug/units/:unitSlug" element={<ArchimedesCalculatorView />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('Archimedes calculator smoke', () => {
  // Several tests chain multiple debounced (300ms) simulate round trips; under
  // CI load that can exceed vitest's 5s default. Raise it for this whole file.
  // findBy / waitFor use Testing Library's own 1s budget, which is not the
  // vitest timeout. The revenue-trend button is inside the simulation results,
  // so a busy runner can paint the plan header and still miss that button.
  vi.setConfig({ testTimeout: 15_000 })

  beforeAll(() => {
    configure({ asyncUtilTimeout: 5_000 })
  })

  afterAll(() => {
    configure({ asyncUtilTimeout: 1_000 })
  })

  beforeEach(() => {
    window.localStorage.removeItem('archimedes-scenario-dock-pinned')
    accessMocks.features = ['vcp.calculator']
    accessMocks.nonclinicalScopeKind = 'unrestricted'
    archimedesMocks.getPlan.mockReset()
    archimedesMocks.getPlannerActuals.mockReset()
    archimedesMocks.listPractices.mockReset()
  })

  it('renders metric cards, lever matrix, compare table, and horizon header', async () => {
    renderCalculator()

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /VCP Calculator/i })).toBeInTheDocument()
    })
    expect(screen.getByText('New private')).toBeInTheDocument()
    expect(screen.getByText('Hrs used')).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })
    const compareCard = screen
      .getByText('Compare scenarios')
      .closest('[data-slot="card"]') as HTMLElement | null
    expect(compareCard).not.toBeNull()
    expect(within(compareCard!).getByText('Final annual')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Database')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Opportunities')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Close')).toBeInTheDocument()
    expect(within(compareCard!).getByText('ATP')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Retention')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Waste')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Decline')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Repurchase')).toBeInTheDocument()
    expect(screen.getByText(/Cumulative revenue · 36 mo/i)).toBeInTheDocument()
    expect(screen.getByText(/Run rate at mo 36/i)).toBeInTheDocument()
    expect(screen.getByText('Lever impact by scenario')).toBeInTheDocument()
    expect(screen.getByLabelText('Projection horizon')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '36 mo' })).toBeInTheDocument()
    // Calculator baseline row — not planner "Current Actuals"
    expect(screen.getAllByText('Baseline').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('Current Actuals')).not.toBeInTheDocument()
    expect(screen.getByText('Close rate')).toBeInTheDocument()
    expect(screen.queryByText(/Revenue right now/i)).not.toBeInTheDocument()
    expect(screen.queryByText('Compare all tabs')).not.toBeInTheDocument()
    expect(screen.queryByText('Top levers')).not.toBeInTheDocument()

    // Calculator keeps all levers editable in the dock
    expect(screen.getByLabelText(/New private-pay opportunities for Baseline/i)).not.toBeDisabled()
    expect(screen.getByLabelText(/Provider hours used for Baseline/i)).not.toBeDisabled()
    expect(screen.getByLabelText(/Close rate for Baseline/i)).not.toBeDisabled()
    expect(screen.queryByRole('button', { name: 'View revenue trend' })).not.toBeInTheDocument()
  })

  it('loads location-scoped trailing actuals when editing a from-actuals site', async () => {
    accessMocks.features = ['vcp.calculator', 'vcp.planner']
    archimedesMocks.listPractices.mockResolvedValue({
      practices: [],
      operationalScopeOrgCount: 1,
    })
    archimedesMocks.getPlan.mockResolvedValue({
      slug: 'plan_actuals',
      name: 'From actuals',
      status: 'draft',
      kind: 'planner',
      startDate: '2026-07-01',
      endDate: null,
      projectionMonths: 36,
      publishedRevisionNumber: null,
      draftRevisionNumber: null,
      defaultModel: null,
      notes: null,
      groups: [],
      units: [
        {
          slug: 'clinic',
          label: 'Main Clinic',
          groupSlug: null,
          targetOrgId: 1,
          targetOrgSlug: 'practice-a',
          targetOrgName: 'Practice A',
          locationId: 42,
          locationSlug: 'main-clinic',
          locationName: 'Main Clinic',
          operatingUnitId: null,
          operatingUnitSlug: null,
          operatingUnitName: null,
          unattributed: false,
          scopeKey: 'loc:42',
          model: { base: { ...DEFAULT_INPUTS } },
          sortOrder: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
    archimedesMocks.getPlannerActuals.mockResolvedValue({
      horizon: 'T12',
      computedAt: '2026-07-01T00:00:00.000Z',
      periodStart: '2025-07-01',
      periodEnd: '2026-06-30',
      practiceOrgCount: 1,
      practiceOrgSlugs: ['practice-a'],
      scope: { kind: 'location', locationId: 42, locationCount: 1, excludesUnattributed: true },
      revenueMonthlySeries: [
        {
          periodStart: '2025-07-01',
          periodEnd: '2025-07-31',
          revenueCents: 10_000,
          revenue: 100,
        },
      ],
      facts: {
        newPatientCohortMonthlySeries: null,
        repurchaseCohortMonthlySeries: null,
      },
    })

    renderCalculator('/vcp?planSlug=plan_actuals&unitSlug=clinic')

    const user = userEvent.setup()
    const trend = await screen.findByRole('button', { name: 'View revenue trend' })
    expect(trend).toBeInTheDocument()
    expect(archimedesMocks.getPlannerActuals).toHaveBeenCalledWith(
      { horizon: 'T12', locationId: 42 },
      undefined,
    )
    await user.click(trend)
    expect(await screen.findByText(/scoped to Main Clinic/)).toBeInTheDocument()
  })

  it('does not request trailing actuals on a from-actuals site without vcp.planner', async () => {
    accessMocks.features = ['vcp.calculator']
    mockFromActualsPlan(
      fromActualsUnit({ kind: 'location', locationId: 42, locationName: 'Main Clinic' }),
      {
        kind: 'location',
        locationId: 42,
        locationCount: 1,
        excludesUnattributed: true,
      },
    )

    renderCalculator('/vcp?planSlug=plan_actuals&unitSlug=clinic')

    await waitFor(() => {
      expect(screen.getByText(/Cumulative revenue · 36 mo/i)).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'View revenue trend' })).not.toBeInTheDocument()
    expect(archimedesMocks.getPlannerActuals).not.toHaveBeenCalled()
  })

  it('does not request trailing actuals on a from-actuals site when the ops portfolio is empty', async () => {
    accessMocks.features = ['vcp.calculator', 'vcp.planner']
    mockFromActualsPlan(
      fromActualsUnit({ kind: 'location', locationId: 42, locationName: 'Main Clinic' }),
      {
        kind: 'location',
        locationId: 42,
        locationCount: 1,
        excludesUnattributed: true,
      },
    )
    archimedesMocks.listPractices.mockResolvedValue({
      practices: [],
      operationalScopeOrgCount: 0,
    })

    renderCalculator('/vcp?planSlug=plan_actuals&unitSlug=clinic')

    await waitFor(() => {
      expect(screen.getByText(/Cumulative revenue · 36 mo/i)).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'View revenue trend' })).not.toBeInTheDocument()
    expect(archimedesMocks.getPlannerActuals).not.toHaveBeenCalled()
  })

  it('requests operating-unit trailing actuals and names that unit', async () => {
    accessMocks.features = ['vcp.calculator', 'vcp.planner']
    mockFromActualsPlan(
      fromActualsUnit({
        kind: 'operating_unit',
        operatingUnitSlug: 'west',
        operatingUnitName: 'West Region',
      }),
      { kind: 'operating_unit', locationCount: 2, excludesUnattributed: false },
    )

    const user = userEvent.setup()
    renderCalculator('/vcp?planSlug=plan_actuals&unitSlug=clinic')

    const trend = await screen.findByRole('button', { name: 'View revenue trend' })
    expect(archimedesMocks.getPlannerActuals).toHaveBeenCalledWith(
      { horizon: 'T12', operatingUnitSlug: 'west' },
      undefined,
    )
    await user.click(trend)
    expect(await screen.findByText(/scoped to West Region/)).toBeInTheDocument()
  })

  it('requests Unattributed trailing actuals with locationId 0', async () => {
    accessMocks.features = ['vcp.calculator', 'vcp.planner']
    mockFromActualsPlan(fromActualsUnit({ kind: 'unattributed' }), {
      kind: 'location',
      locationId: 0,
      locationCount: 1,
      excludesUnattributed: false,
    })

    const user = userEvent.setup()
    renderCalculator('/vcp?planSlug=plan_actuals&unitSlug=clinic')

    const trend = await screen.findByRole('button', { name: 'View revenue trend' })
    expect(archimedesMocks.getPlannerActuals).toHaveBeenCalledWith(
      { horizon: 'T12', locationId: 0 },
      undefined,
    )
    await user.click(trend)
    expect(await screen.findByText(/scoped to the Unattributed bucket/)).toBeInTheDocument()
  })

  it('does not load trailing actuals for a virtual plan site', async () => {
    accessMocks.features = ['vcp.calculator', 'vcp.planner']
    archimedesMocks.listPractices.mockResolvedValue({
      practices: [],
      operationalScopeOrgCount: 1,
    })
    archimedesMocks.getPlan.mockResolvedValue({
      slug: 'plan_virtual',
      name: 'Virtual',
      status: 'draft',
      kind: 'calculator',
      startDate: '2026-07-01',
      endDate: null,
      projectionMonths: 36,
      publishedRevisionNumber: null,
      draftRevisionNumber: null,
      defaultModel: null,
      notes: null,
      groups: [],
      units: [
        {
          slug: 'site',
          label: 'Site',
          groupSlug: null,
          targetOrgId: null,
          targetOrgSlug: null,
          targetOrgName: null,
          locationId: null,
          locationSlug: null,
          locationName: null,
          operatingUnitId: null,
          operatingUnitSlug: null,
          operatingUnitName: null,
          unattributed: false,
          scopeKey: null,
          model: { base: { ...DEFAULT_INPUTS } },
          sortOrder: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    renderCalculator('/vcp?planSlug=plan_virtual&unitSlug=site')

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /VCP Calculator/i })).toBeInTheDocument()
    })
    await waitFor(() => {
      expect(screen.getByText(/Cumulative revenue · 36 mo/i)).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'View revenue trend' })).not.toBeInTheDocument()
    expect(archimedesMocks.getPlannerActuals).not.toHaveBeenCalled()
  })

  it('creates a scenario from a Baseline lever cell and re-simulates on horizon change', async () => {
    const user = userEvent.setup()
    renderCalculator()

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /New scenario from Baseline with Close rate improved by 10%/i,
        }),
      ).toBeEnabled()
    })

    await user.click(
      screen.getByRole('button', {
        name: /New scenario from Baseline with Close rate improved by 10%/i,
      }),
    )

    await waitFor(() => {
      expect(screen.getByText(/Close rate \+10%/i)).toBeInTheDocument()
    })

    archimedesMocks.simulate.mockClear()
    await user.click(screen.getByRole('radio', { name: '12 mo' }))

    await waitFor(() => {
      expect(archimedesMocks.simulate).toHaveBeenCalled()
      const body = archimedesMocks.simulate.mock.calls.at(-1)?.[0] as { horizon?: number }
      expect(body.horizon).toBe(12)
    })
  })

  it('seeds the improved lever value and requests demand mode when creating from a Baseline cell', async () => {
    const user = userEvent.setup()
    renderCalculator()

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /New scenario from Baseline with New private-pay opportunities improved by 10%/i,
        }),
      ).toBeEnabled()
    })

    archimedesMocks.simulate.mockClear()
    await user.click(
      screen.getByRole('button', {
        name: /New scenario from Baseline with New private-pay opportunities improved by 10%/i,
      }),
    )

    const scenarioName = /New private-pay opportunities \+10%/i
    await waitFor(() => {
      expect(screen.getByText(scenarioName)).toBeInTheDocument()
    })

    // Display rounds step≥1 levers; state still carries 25 * 1.1 = 27.5.
    const demandInput = screen.getByLabelText(
      /New private-pay opportunities for New private-pay opportunities \+10%/i,
    ) as HTMLInputElement
    expect(demandInput.value).toBe('28')

    await waitFor(() => {
      expect(archimedesMocks.simulate).toHaveBeenCalled()
      const body = lastSimulateBody()
      expectSimulatePayloadOmitsDisplayChrome(body)
      expect(body.throughputSource).toBe('hours')
      const created = body.scenarios?.find((s) => s.vals.availNew != null)
      expect(created?.throughputSource).toBe('demand')
      expect(created?.vals.availNew).toBeCloseTo(27.5, 5)
    })
  })

  it('omits scenario name and color from simulate payloads', async () => {
    const user = userEvent.setup()
    renderCalculator()

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /\+ Add scenario/i }))
    await waitFor(() => {
      expect(screen.getByText('Scenario 1')).toBeInTheDocument()
    })

    await waitFor(() => {
      expect(archimedesMocks.simulate).toHaveBeenCalled()
      expectSimulatePayloadOmitsDisplayChrome(lastSimulateBody())
    })
  })

  it('does not refetch simulate when renaming or changing scenario color', async () => {
    const user = userEvent.setup()
    renderCalculator()

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /\+ Add scenario/i }))
    await waitFor(() => {
      expect(screen.getByText('Scenario 1')).toBeInTheDocument()
    })
    await waitFor(() => expect(archimedesMocks.simulate).toHaveBeenCalled())
    await waitForSimulateDebounce()
    const callsBefore = archimedesMocks.simulate.mock.calls.length

    await user.click(screen.getByRole('button', { name: /Rename Scenario 1/i }))
    const nameInput = screen.getByLabelText('Scenario name')
    await user.clear(nameInput)
    await user.type(nameInput, 'Renamed')
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(screen.getByText('Renamed')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /Change color for Renamed/i }))
    await user.click(screen.getByRole('option', { name: 'oklch(0.55 0.14 250)' }))

    await waitForSimulateDebounce()
    expect(archimedesMocks.simulate.mock.calls.length).toBe(callsBefore)
  })

  it('forks from an existing scenario column and chains lever improvements', async () => {
    const user = userEvent.setup()
    archimedesMocks.getMeta.mockResolvedValue(META)
    archimedesMocks.simulate.mockImplementation(
      async (req: {
        scenarios?: Array<{ id: string; vals: Record<string, number> }>
        horizon?: number
      }) => ({
        ...SIM,
        scenarios: (req.scenarios ?? []).map((s) => ({
          id: s.id,
          name: s.id,
          color: '#2563eb',
          sim: { ...minimalSim(req.horizon ?? 36), cumRev: 400000, finalAnnual: 150000 },
          sensitivity: CLOSE_SENSITIVITY,
        })),
      }),
    )

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <ArchimedesCalculatorView />
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /New scenario from Baseline with Close rate improved by 10%/i,
        }),
      ).toBeEnabled()
    })

    await user.click(
      screen.getByRole('button', {
        name: /New scenario from Baseline with Close rate improved by 10%/i,
      }),
    )

    await waitFor(() => {
      expect(screen.getByText(/^Close rate \+10%$/i)).toBeInTheDocument()
    })

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /New scenario from Close rate \+10% with New private-pay opportunities improved by 10%/i,
        }),
      ).toBeEnabled()
    })

    archimedesMocks.simulate.mockClear()
    await user.click(
      screen.getByRole('button', {
        name: /New scenario from Close rate \+10% with New private-pay opportunities improved by 10%/i,
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByText(/Close rate \+10% \+ New private-pay opportunities \+10%/i),
      ).toBeInTheDocument()
    })

    await waitFor(() => {
      expect(archimedesMocks.simulate).toHaveBeenCalled()
      const body = lastSimulateBody()
      expectSimulatePayloadOmitsDisplayChrome(body)
      const created = body.scenarios?.find(
        (s) => s.vals.closeRate != null && s.vals.availNew != null,
      )
      expect(created?.throughputSource).toBe('demand')
      expect(created?.vals.closeRate).toBeCloseTo(60.5, 5)
      expect(created?.vals.availNew).toBeCloseTo(27.5, 5)
    })
  })

  it('forking a lever from one scenario leaves another scenario throughputSource untouched', async () => {
    const user = userEvent.setup()
    renderCalculator()

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /\+ Add scenario/i }))
    await waitFor(() => {
      expect(screen.getByText('Scenario 1')).toBeInTheDocument()
    })

    await waitFor(() => expect(archimedesMocks.simulate).toHaveBeenCalled())
    await waitForSimulateDebounce()
    archimedesMocks.simulate.mockClear()

    await user.click(
      screen.getByRole('button', {
        name: /New scenario from Baseline with Close rate improved by 10%/i,
      }),
    )
    await waitFor(() => {
      expect(screen.getByText(/^Close rate \+10%$/i)).toBeInTheDocument()
    })

    await waitFor(() => {
      expect(archimedesMocks.simulate).toHaveBeenCalled()
      const body = lastSimulateBody()
      const hoursScenario = body.scenarios?.find((s) => s.throughputSource === 'hours')
      const demandScenarios = body.scenarios?.filter((s) => s.throughputSource === 'demand') ?? []
      expect(hoursScenario?.vals).toEqual({})
      expect(demandScenarios).toHaveLength(1)
      expect(demandScenarios[0]?.vals.closeRate).toBeCloseTo(60.5, 5)
    })
  })

  it('disables create when the lever is already at its bound on Baseline', async () => {
    archimedesMocks.getMeta.mockResolvedValue({
      ...META,
      defaults: { ...DEFAULT_INPUTS, closeRate: 100 },
    })
    archimedesMocks.simulate.mockResolvedValue(SIM)

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <ArchimedesCalculatorView />
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /New scenario from Baseline with Close rate improved by 10%/i,
        }),
      ).toBeDisabled()
    })
  })

  it('exposes a pin toggle that starts pressed and can auto-hide the dock', async () => {
    const user = userEvent.setup()
    window.localStorage.removeItem('archimedes-scenario-dock-pinned')
    renderCalculator()

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Scenario inputs/i })).toBeInTheDocument()
    })

    const pinToggle = screen.getByRole('button', { name: /Auto-hide scenario inputs/i })
    expect(pinToggle).toHaveAttribute('aria-pressed', 'true')

    await user.click(pinToggle)

    await waitFor(() => {
      const unpinned = screen.getByRole('button', { name: /Pin scenario inputs/i })
      expect(unpinned).toHaveAttribute('aria-pressed', 'false')
    })
    expect(window.localStorage.getItem('archimedes-scenario-dock-pinned')).toBe('0')
  })

  it('opens the help pane from either ? and keeps dock inputs editable', async () => {
    const user = userEvent.setup()
    renderCalculator()

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /VCP Calculator/i })).toBeInTheDocument()
    })

    const closeRateHelp = /Usually the hardest lever to move/i
    expect(screen.queryByText(closeRateHelp)).not.toBeInTheDocument()
    expect(screen.queryByText(/Capacity is the constraint/i)).not.toBeInTheDocument()

    const helpButtons = screen.getAllByRole('button', {
      name: 'Inputs and how the engine works',
    })
    expect(helpButtons).toHaveLength(2)

    await user.click(helpButtons[0]!)
    expect(
      screen.getByRole('heading', { name: 'Inputs and how the engine works' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Capacity is the constraint/i)).toBeInTheDocument()
    expect(screen.getByText(closeRateHelp)).toBeInTheDocument()

    await user.click(helpButtons[0]!)
    expect(
      screen.queryByRole('heading', { name: 'Inputs and how the engine works' }),
    ).not.toBeInTheDocument()

    await user.click(helpButtons[1]!)
    expect(
      screen.getByRole('heading', { name: 'Inputs and how the engine works' }),
    ).toBeInTheDocument()

    const closeRateInput = screen.getByLabelText(/Close rate for Baseline/i) as HTMLInputElement
    await user.click(closeRateInput)
    expect(closeRateInput).toHaveFocus()
    fireEvent.change(closeRateInput, { target: { value: '42' } })
    expect(closeRateInput).toHaveValue(42)
    expect(
      screen.getByRole('heading', { name: 'Inputs and how the engine works' }),
    ).toBeInTheDocument()
  })

  it('shows Save as plan when the user can persist plans', async () => {
    renderCalculator()
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /VCP Calculator/i })).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: /Save as plan/i })).toBeInTheDocument()
  })

  it('hides Save as plan when nonclinical scope is units', async () => {
    accessMocks.nonclinicalScopeKind = 'units'
    renderCalculator()
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /VCP Calculator/i })).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: /Save as plan/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: /Save as plan/i })).not.toBeInTheDocument()
  })

  it('hydrates a site from the plan unit route', async () => {
    archimedesMocks.getPlan.mockResolvedValue({
      slug: 'plan_actuals',
      name: 'From actuals',
      status: 'draft',
      kind: 'planner',
      startDate: '2026-07-01',
      endDate: null,
      projectionMonths: 36,
      publishedRevisionNumber: null,
      draftRevisionNumber: null,
      defaultModel: null,
      notes: null,
      groups: [],
      units: [
        {
          slug: 'clinic',
          label: 'Main Clinic',
          groupSlug: null,
          targetOrgId: null,
          targetOrgSlug: null,
          targetOrgName: null,
          locationId: null,
          locationSlug: null,
          locationName: null,
          operatingUnitId: null,
          operatingUnitSlug: null,
          operatingUnitName: null,
          unattributed: false,
          scopeKey: null,
          model: { base: { ...DEFAULT_INPUTS } },
          sortOrder: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    renderUnitRoute('clinic')

    expect(await screen.findByRole('heading', { name: /VCP Calculator/i })).toBeInTheDocument()
    const planLink = await screen.findByRole('link', { name: 'From actuals' })
    expect(planLink).toHaveAttribute('href', '/vcp/plans/plan_actuals')
  })

  it('does not open the sandbox calculator when the plan unit is missing', async () => {
    archimedesMocks.getPlan.mockResolvedValue({
      slug: 'plan_actuals',
      name: 'From actuals',
      status: 'draft',
      kind: 'planner',
      startDate: '2026-07-01',
      endDate: null,
      projectionMonths: 36,
      publishedRevisionNumber: null,
      draftRevisionNumber: null,
      defaultModel: null,
      notes: null,
      groups: [],
      units: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    renderUnitRoute('missing')

    expect(await screen.findByText('Site not on this plan')).toBeInTheDocument()
    expect(screen.getByText('This plan does not include that site.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to plan' })).toHaveAttribute(
      'href',
      '/vcp/plans/plan_actuals',
    )
    expect(screen.queryByRole('heading', { name: /VCP Calculator/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Close rate for Baseline/i)).not.toBeInTheDocument()
  })

  it('says the plan could not be opened when the plan request fails', async () => {
    archimedesMocks.getPlan.mockRejectedValue(new Error('plan missing'))

    renderUnitRoute('clinic')

    expect(await screen.findByText('Could not open this plan')).toBeInTheDocument()
    expect(screen.getByText('plan missing')).toBeInTheDocument()
    expect(screen.queryByText('Site not on this plan')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to plan' })).toHaveAttribute(
      'href',
      '/vcp/plans/plan_actuals',
    )
    expect(screen.queryByRole('heading', { name: /VCP Calculator/i })).not.toBeInTheDocument()
  })

  it('hides the previous site while another plan unit is loading', async () => {
    let releaseOther: ((plan: ReturnType<typeof planWithUnit>) => void) | undefined
    archimedesMocks.getPlan.mockImplementation(async (slug: string) => {
      if (slug === 'plan_b') {
        return new Promise((resolve) => {
          releaseOther = resolve
        })
      }
      return planWithUnit({
        slug: 'plan_actuals',
        name: 'From actuals',
        unitSlug: 'clinic',
        label: 'Main Clinic',
      })
    })

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    archimedesMocks.getMeta.mockResolvedValue(META)
    archimedesMocks.simulate.mockResolvedValue(SIM)
    archimedesMocks.listPractices.mockResolvedValue({
      practices: [],
      operationalScopeOrgCount: 0,
    })
    const user = userEvent.setup()
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/vcp/plans/plan_actuals/units/clinic']}>
            <Routes>
              <Route element={<UnitRouteSwitch />}>
                <Route
                  path="/vcp/plans/:slug/units/:unitSlug"
                  element={<ArchimedesCalculatorView />}
                />
              </Route>
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )

    expect(await screen.findByRole('link', { name: 'From actuals' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Open other site' }))
    expect(await screen.findByText('Loading calculator…')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'From actuals' })).not.toBeInTheDocument()

    releaseOther?.(
      planWithUnit({
        slug: 'plan_b',
        name: 'Other plan',
        unitSlug: 'other',
        label: 'Other Clinic',
      }),
    )
    expect(await screen.findByRole('link', { name: 'Other plan' })).toBeInTheDocument()
  })
})
