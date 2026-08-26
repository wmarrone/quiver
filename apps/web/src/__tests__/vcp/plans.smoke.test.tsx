import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { VcpPlansListView } from '@/components/vcp/VcpPlansListView'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { VcpPlanListResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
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
  ],
}

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: () => ({
    data: { features: ['vcp.calculator', 'vcp.planner'] },
    isLoading: false,
    isError: false,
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
    renderList()
    expect(screen.getByRole('heading', { name: /Value Creation Plans/i })).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Demo plan' })).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: /Create from actuals/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /From clinic actuals/i })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Empty plan/i })).toBeInTheDocument()
  })
})
