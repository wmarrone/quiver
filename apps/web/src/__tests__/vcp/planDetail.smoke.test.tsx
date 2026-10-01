import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { VcpPlanDetailView } from '@/components/vcp/VcpPlanDetailView'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { VcpPlanDetailResponse, VcpPlanProjectResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const accessMocks = vi.hoisted(() => ({
  features: ['vcp.calculator', 'vcp.planner'] as string[],
  nonclinicalScopeKind: 'unrestricted' as 'unrestricted' | 'none' | 'units' | undefined,
  opsCount: 0,
  opsSuccess: true,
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

vi.mock('@/hooks/useOpsScopePractices', () => ({
  useOpsScopePracticesQuery: () => ({
    data: { operationalScopeOrgCount: accessMocks.opsCount },
    isSuccess: accessMocks.opsSuccess,
    isLoading: false,
    isError: !accessMocks.opsSuccess,
  }),
}))

const PLAN: VcpPlanDetailResponse = {
  slug: 'plan_demo',
  name: 'Demo plan',
  status: 'draft',
  kind: 'calculator',
  startDate: '2027-03-01',
  endDate: '2032-02-29',
  projectionMonths: 60,
  publishedRevisionNumber: null,
  draftRevisionNumber: null,
  defaultModel: null,
  notes: null,
  groups: [],
  units: [
    {
      slug: 'main',
      label: 'Main',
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
      scopeKey: null,
      unattributed: false,
      model: { base: {} as never },
      sortOrder: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
}

function projectionFor(months: 12 | 24 | 36 | 60): VcpPlanProjectResponse {
  const stubSim = {
    cumRev: months * 1000,
    monthlyNow: 1000,
    annualNow: 12_000,
    finalMonthly: 1100,
    finalAnnual: 13_200,
    revPerHourNow: 250,
    series: [],
  } as unknown as VcpPlanProjectResponse['units'][number]['sim']
  return {
    projectionMonths: months,
    tornadoPct: 10,
    units: [
      {
        unitSlug: 'main',
        label: 'Main',
        groupSlug: null,
        sim: stubSim,
        baselineSim: {
          ...stubSim,
          cumRev: months * 800,
          finalAnnual: 12_000,
          finalMonthly: 1000,
        },
        topLevers: [
          {
            key: 'closeRate',
            label: 'Close rate',
            impact: 20_000,
            adjusted: 4_000,
            diff: 5,
          },
        ],
      },
    ],
    groupSubtotals: [],
    planTotal: {
      cumRev: months * 1000,
      monthlyNow: 1000,
      annualNow: 12_000,
      finalMonthly: 1100,
      finalAnnual: 13_200,
      unitCount: 1,
    },
    planBaseline: {
      cumRev: months * 800,
      monthlyNow: 1000,
      annualNow: 12_000,
      finalMonthly: 1000,
      finalAnnual: 12_000,
    },
    planTopLevers: [
      {
        key: 'closeRate',
        label: 'Close rate',
        impact: 20_000,
        adjusted: 4_000,
        diff: 5,
      },
    ],
  }
}

let currentPlan: VcpPlanDetailResponse = PLAN

const projectPlan = vi.fn(async (_slug: string, query?: { months?: 12 | 24 | 36 | 60 }) =>
  projectionFor(query?.months ?? 36),
)

const getPlannerActuals = vi.fn(async () => ({
  horizon: 'T12' as const,
  computedAt: '2026-07-01T00:00:00.000Z',
  periodStart: '2025-07-01',
  periodEnd: '2026-06-30',
  practiceOrgCount: 1,
  practiceOrgSlugs: ['practice-a'],
  scope: { kind: 'practice' as const, locationCount: 1, excludesUnattributed: false },
  revenueMonthlySeries: [
    {
      periodStart: '2025-07-01',
      periodEnd: '2025-07-31',
      revenueCents: 10_000,
      revenue: 100,
    },
  ],
  newPatientChannelMonthlySeries: [
    { periodStart: '2025-07-01', periodEnd: '2025-07-31', privateCount: 2, tpaCount: 1 },
  ],
  activeDatabaseMonthlySeries: [{ periodStart: '2025-07-01', periodEnd: '2025-07-31', count: 40 }],
  activeDatabaseDeclineMonthlySeries: [
    {
      periodStart: '2025-07-01',
      periodEnd: '2025-07-31',
      fellOutCount: 1,
      priorActiveCount: 40,
      declineRatePercent: 2.5,
    },
  ],
  hoursAvailableMonthlySeries: [{ periodStart: '2025-07-01', periodEnd: '2025-07-31', hours: 160 }],
  usedProviderHoursMonthlySeries: [
    { periodStart: '2025-07-01', periodEnd: '2025-07-31', hours: 120 },
  ],
}))

vi.mock('@/providers/ApiClientProvider', async () => {
  const actual = await vi.importActual<typeof ApiClientProviderModule>(
    '@/providers/ApiClientProvider',
  )
  return {
    ...actual,
    useApiClient: () => ({
      vcp: {
        getPlan: vi.fn(async () => currentPlan),
        patchPlan: vi.fn(async () => PLAN),
        setPlanStatus: vi.fn(async () => PLAN),
        deletePlan: vi.fn(async () => undefined),
        createPlanGroup: vi.fn(async () => PLAN),
        createPlanUnit: vi.fn(async () => PLAN),
        patchPlanUnit: vi.fn(async () => PLAN),
        deletePlanGroup: vi.fn(async () => PLAN),
        deletePlanUnit: vi.fn(async () => PLAN),
        projectPlan,
        getPlannerActuals,
        getPlanRevision: vi.fn(async () => projectionFor(60)),
        startPlanRevision: vi.fn(),
        discardPlanDraftRevision: vi.fn(),
        publishPlanRevision: vi.fn(),
      },
    }),
  }
})

vi.mock('@/hooks/useOrgContext', () => ({
  useOrgContext: () => ({ xOrgContext: undefined }),
}))

function renderDetail() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <ApiClientProvider baseUrl={testApiBase}>
        <MemoryRouter initialEntries={['/vcp/plans/plan_demo']}>
          <Routes>
            <Route path="/vcp/plans/:slug" element={<VcpPlanDetailView />} />
          </Routes>
        </MemoryRouter>
      </ApiClientProvider>
    </QueryClientProvider>,
  )
}

describe('VcpPlanDetailView horizon', () => {
  beforeEach(() => {
    getPlannerActuals.mockClear()
    projectPlan.mockReset()
    projectPlan.mockImplementation(async (_slug: string, query?: { months?: 12 | 24 | 36 | 60 }) =>
      projectionFor(query?.months ?? 36),
    )
    currentPlan = PLAN
    accessMocks.opsCount = 0
    accessMocks.opsSuccess = true
    accessMocks.features = ['vcp.calculator', 'vcp.planner']
    accessMocks.nonclinicalScopeKind = 'unrestricted'
  })

  it('links a site to the plan unit calculator', async () => {
    renderDetail()
    const edit = await screen.findByRole('link', { name: 'Edit Main in Calculator' })
    expect(edit).toHaveAttribute('href', '/vcp/plans/plan_demo/units/main')
  })

  it('seeds horizon from plan.projectionMonths and reprojects when horizon changes', async () => {
    const user = userEvent.setup()
    renderDetail()

    await waitFor(() => {
      expect(screen.getByText('Projection')).toBeInTheDocument()
    })

    await waitFor(() => {
      // PLAN fixture has projectionMonths: 60
      expect(projectPlan).toHaveBeenCalledWith('plan_demo', { months: 60 }, undefined)
    })

    expect(screen.getByText('Breakout')).toBeInTheDocument()
    expect(screen.getByLabelText('Start month')).toHaveValue('2027-03')
    expect(screen.getByText('Suggested actions')).toBeInTheDocument()
    expect(screen.queryByText(/Projection horizon \d+ months/i)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Projection horizon')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: '12 mo' }))

    await waitFor(() => {
      expect(projectPlan).toHaveBeenCalledWith('plan_demo', { months: 12 }, undefined)
    })
  })

  it('hides Refresh from actuals on planner plans when ops scope is empty', async () => {
    currentPlan = { ...PLAN, kind: 'planner' }
    accessMocks.opsCount = 0
    renderDetail()
    await waitFor(() => {
      expect(screen.getByText('Projection')).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: /Refresh from actuals/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'View revenue trend' })).not.toBeInTheDocument()
    expect(getPlannerActuals).not.toHaveBeenCalled()
  })

  it('shows trailing actuals charts on a from-actuals plan', async () => {
    accessMocks.opsCount = 1
    currentPlan = { ...PLAN, kind: 'planner' }
    renderDetail()
    expect(await screen.findByRole('button', { name: 'View revenue trend' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View active database trend' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View available hours trend' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View new patient trend' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View decline rate trend' })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'View repurchase opportunity trend' }),
    ).not.toBeInTheDocument()
    expect(getPlannerActuals).toHaveBeenCalledWith({ horizon: 'T12' }, undefined)
  })

  it('does not show trailing actuals charts on a virtual plan', async () => {
    accessMocks.opsCount = 1
    currentPlan = PLAN
    renderDetail()
    await waitFor(() => {
      expect(screen.getByText('Suggested actions')).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'View revenue trend' })).not.toBeInTheDocument()
    expect(getPlannerActuals).not.toHaveBeenCalled()
  })

  it('shows Amend and freeze copy on an active plan, and hides refresh', async () => {
    currentPlan = {
      ...PLAN,
      status: 'active',
      kind: 'planner',
      publishedRevisionNumber: 1,
      draftRevisionNumber: null,
    }
    accessMocks.opsCount = 2
    renderDetail()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Amend' })).toBeInTheDocument()
    })
    expect(screen.getByText(/Frozen as revision 1/i)).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'View revenue trend' })).toBeInTheDocument()
    expect(getPlannerActuals).toHaveBeenCalledWith({ horizon: 'T12' }, undefined)
    expect(screen.queryByRole('button', { name: /Refresh from actuals/i })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Start month')).toBeDisabled()
    expect(projectPlan).not.toHaveBeenCalled()
  })

  it('shows virtual-plan copy and a start-month prompt when startDate is missing', async () => {
    currentPlan = { ...PLAN, startDate: null }
    renderDetail()
    await waitFor(() => {
      expect(screen.getByText(/virtual plan/i)).toBeInTheDocument()
    })
    expect(screen.getByText(/Start month required/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Start month')).toBeInTheDocument()
  })

  it('does not show a $0 total when the projection has no sites', async () => {
    projectPlan.mockResolvedValue({
      ...projectionFor(60),
      units: [],
      planTotal: {
        cumRev: 0,
        monthlyNow: 0,
        annualNow: 0,
        finalMonthly: 0,
        finalAnnual: 0,
        unitCount: 0,
      },
    })
    renderDetail()
    await waitFor(() => {
      expect(screen.getAllByText('Plan could not be calculated').length).toBeGreaterThan(0)
    })
    expect(screen.queryByText('$0k')).not.toBeInTheDocument()
    expect(screen.queryByText('Flat')).not.toBeInTheDocument()
    expect(screen.queryByText('—')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add site' })).toBeInTheDocument()
  })

  it('shows a running state instead of dashes while the projection is in flight', async () => {
    projectPlan.mockImplementation(() => new Promise(() => {}))
    renderDetail()
    await waitFor(() => {
      expect(screen.getAllByText(/Running projection/i).length).toBeGreaterThan(0)
    })
    expect(screen.queryByText('$0k')).not.toBeInTheDocument()
    expect(screen.queryByText('Flat')).not.toBeInTheDocument()
    expect(screen.queryByText('—')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add site' })).toBeInTheDocument()
  })

  it('reports a failed projection without painting dashes or unmounting the site editor', async () => {
    projectPlan.mockRejectedValue(new Error('projection failed'))
    renderDetail()
    await waitFor(() => {
      expect(screen.getByText('Action failed')).toBeInTheDocument()
    })
    expect(screen.getByText(/projection failed/i)).toBeInTheDocument()
    expect(screen.queryByText('$0k')).not.toBeInTheDocument()
    expect(screen.queryByText('Flat')).not.toBeInTheDocument()
    expect(screen.queryByText('—')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add site' })).toBeInTheDocument()
    expect(screen.getByText('Main')).toBeInTheDocument()
  })

  it('does not paint dashes when only some sites have a series', async () => {
    currentPlan = {
      ...PLAN,
      units: [PLAN.units[0]!, { ...PLAN.units[0]!, slug: 'other', label: 'Other' }],
    }
    renderDetail()
    await waitFor(() => {
      expect(screen.getAllByText('Plan could not be calculated').length).toBeGreaterThan(0)
    })
    expect(screen.getByText('Other')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add site' })).toBeInTheDocument()
    expect(screen.queryByText('—')).not.toBeInTheDocument()
    expect(screen.queryByText('$0k')).not.toBeInTheDocument()
    expect(screen.queryByText('Flat')).not.toBeInTheDocument()
  })

  it('keeps the site editor mounted while a new horizon is still projecting', async () => {
    const user = userEvent.setup()
    let gate: Promise<void> = Promise.resolve()
    projectPlan.mockImplementation(async (_slug: string, query?: { months?: number }) => {
      if (query?.months === 12) await gate
      return projectionFor((query?.months ?? 36) as 12 | 24 | 36 | 60)
    })
    renderDetail()
    await waitFor(() => {
      expect(screen.getByText('Suggested actions')).toBeInTheDocument()
    })
    let release = () => {}
    gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await user.click(screen.getByRole('radio', { name: '12 mo' }))
    await waitFor(() => {
      expect(projectPlan).toHaveBeenCalledWith('plan_demo', { months: 12 }, undefined)
    })
    expect(screen.getByRole('button', { name: 'Add site' })).toBeInTheDocument()
    expect(screen.queryByText('Running projection…')).not.toBeInTheDocument()
    release()
  })

  it('reports a failed live projection on a frozen plan that has a draft', async () => {
    currentPlan = {
      ...PLAN,
      status: 'active',
      publishedRevisionNumber: 1,
      draftRevisionNumber: 2,
    }
    projectPlan.mockRejectedValue(new Error('projection failed'))
    renderDetail()
    await waitFor(() => {
      expect(screen.getByText('Action failed')).toBeInTheDocument()
    })
    expect(screen.getByText(/projection failed/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add site' })).toBeInTheDocument()
  })

  it('slices the published series on a frozen plan without reprojecting', async () => {
    const user = userEvent.setup()
    currentPlan = {
      ...PLAN,
      status: 'active',
      kind: 'planner',
      publishedRevisionNumber: 1,
      draftRevisionNumber: null,
      units: [
        {
          ...PLAN.units[0]!,
          targetOrgId: 9,
          locationId: 3,
          scopeKey: 'org:9:loc:3',
        },
      ],
    }
    renderDetail()
    await waitFor(() => {
      expect(screen.getByText(/Frozen as revision 1/i)).toBeInTheDocument()
    })
    const callsBefore = projectPlan.mock.calls.length
    await user.click(screen.getByRole('radio', { name: '12 mo' }))
    expect(projectPlan.mock.calls.length).toBe(callsBefore)
  })
})
