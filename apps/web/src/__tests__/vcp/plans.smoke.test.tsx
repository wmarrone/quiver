import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { VcpPlansListView } from '@/components/vcp/VcpPlansListView'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { VcpPlanListResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'

const LIST: VcpPlanListResponse = {
  plans: [
    {
      slug: 'plan_demo',
      name: 'Demo plan',
      status: 'draft',
      kind: 'calculator',
      startDate: null,
      endDate: null,
      projectionMonths: 36,
      unitCount: 1,
      groupCount: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      slug: 'plan_actuals',
      name: 'Clinic actuals plan',
      status: 'draft',
      kind: 'planner',
      startDate: null,
      endDate: null,
      projectionMonths: 36,
      unitCount: 4,
      groupCount: 2,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ],
}

const accessMocks = vi.hoisted(() => ({
  features: ['vcp.calculator', 'vcp.planner'] as string[],
  nonclinicalScopeKind: 'unrestricted' as 'unrestricted' | 'none' | 'units' | undefined,
  opsCount: 2,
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

vi.mock('@/providers/ApiClientProvider', async () => {
  const actual = await vi.importActual<typeof ApiClientProviderModule>(
    '@/providers/ApiClientProvider',
  )
  return {
    ...actual,
    useApiClient: () => ({
      vcp: {
        listPlans: vi.fn(async () => LIST),
        createPlan: vi.fn(),
        getPlan: vi.fn(),
        patchPlan: vi.fn(),
        setPlanStatus: vi.fn(),
        deletePlan: vi.fn(),
        createPlanGroup: vi.fn(),
        patchPlanGroup: vi.fn(),
        deletePlanGroup: vi.fn(),
        createPlanUnit: vi.fn(),
        patchPlanUnit: vi.fn(),
        deletePlanUnit: vi.fn(),
        projectPlan: vi.fn(),
        createPlanFromBreakout: vi.fn(),
        refreshPlanFromActuals: vi.fn(),
      },
    }),
  }
})

vi.mock('@/hooks/useOrgContext', () => ({
  useOrgContext: () => ({ xOrgContext: undefined }),
}))

function renderList() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={qc}>
      <ApiClientProvider baseUrl={testApiBase}>
        <MemoryRouter>
          <VcpPlansListView />
        </MemoryRouter>
      </ApiClientProvider>
    </QueryClientProvider>,
  )
}

describe('vcp plans list smoke', () => {
  it('renders plans list with a draft plan', async () => {
    accessMocks.opsCount = 2
    accessMocks.opsSuccess = true
    accessMocks.features = ['vcp.calculator', 'vcp.planner']
    accessMocks.nonclinicalScopeKind = 'unrestricted'
    renderList()
    expect(screen.getByRole('heading', { name: /Value Creation Plans/i })).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Demo plan' })).toBeInTheDocument()
    })
    expect(screen.getByRole('link', { name: 'Clinic actuals plan' })).toBeInTheDocument()
    expect(screen.getByText('Virtual')).toBeInTheDocument()
    expect(screen.getByText('From actuals')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Type' })).toBeInTheDocument()
    expect(screen.getByLabelText('Start month')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Create from actuals/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /From clinic actuals/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Empty plan/i })).toBeInTheDocument()
  })

  it('hides From clinic actuals when ops scope is empty', async () => {
    accessMocks.opsCount = 0
    accessMocks.opsSuccess = true
    accessMocks.features = ['vcp.calculator', 'vcp.planner']
    accessMocks.nonclinicalScopeKind = 'unrestricted'
    renderList()
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Demo plan' })).toBeInTheDocument()
    })
    expect(screen.queryByRole('radio', { name: /From clinic actuals/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Create empty plan/i })).toBeInTheDocument()
  })

  it('requires a start month before create is enabled', async () => {
    const user = userEvent.setup()
    accessMocks.opsCount = 0
    accessMocks.opsSuccess = true
    accessMocks.features = ['vcp.calculator']
    accessMocks.nonclinicalScopeKind = 'unrestricted'
    renderList()
    await waitFor(() => {
      expect(screen.getByLabelText('Start month')).toBeInTheDocument()
    })
    await user.type(screen.getByLabelText('Plan name'), 'Needs a month')
    await user.clear(screen.getByLabelText('Start month'))
    expect(screen.getByRole('button', { name: /Create empty plan/i })).toBeDisabled()
  })
})
