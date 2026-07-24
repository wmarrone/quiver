import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { ShellSelector } from '@/shells/ShellSelector'
import VcpLegacyPlannerRoute from '@/routes/vcp/legacy-planner'
import type { VcpPlannerActualsResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const baseMockActuals: VcpPlannerActualsResponse = {
  horizon: 'T12',
  computedAt: '2026-06-04T00:00:00.000Z',
  periodStart: '2025-06-01',
  periodEnd: '2026-05-31',
  practiceOrgCount: 1,
  practiceOrgSlugs: ['practice-a'],
  revenueCents: 25000000,
  revenueActual: 250000,
  revenueMonthlySeries: [
    { periodStart: '2025-06-01', periodEnd: '2025-06-30', revenueCents: 20000000, revenue: 200000 },
    { periodStart: '2025-07-01', periodEnd: '2025-07-31', revenueCents: 2500000, revenue: 25000 },
    { periodStart: '2025-08-01', periodEnd: '2025-08-31', revenueCents: 2500000, revenue: 25000 },
  ],
  totalUnitCountActual: 120,
  tpaUnitCountActual: 30,
  tpaUnitPercentActual: 25,
  averageTransactionPriceActual: 2500,
  privateAverageTransactionPriceActual: null,
  tpaFitFeeActual: null,
  tpaAddlRevenueActual: null,
  activeDatabaseCountActual: 1842,
  activeDatabaseMonthlySeries: [
    { periodStart: '2026-03-01', periodEnd: '2026-03-31', count: 1700 },
    { periodStart: '2026-04-01', periodEnd: '2026-04-30', count: 1780 },
    { periodStart: '2026-05-01', periodEnd: '2026-05-31', count: 1842 },
  ],
  activeDatabaseDeclineRateActual: 4.2,
  activeDatabaseDeclineMonthlySeries: [
    {
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      fellOutCount: 42,
      priorActiveCount: 1700,
      declineRatePercent: 2.5,
    },
    {
      periodStart: '2026-04-01',
      periodEnd: '2026-04-30',
      fellOutCount: 38,
      priorActiveCount: 1780,
      declineRatePercent: 2.1,
    },
    {
      periodStart: '2026-05-01',
      periodEnd: '2026-05-31',
      fellOutCount: 35,
      priorActiveCount: 1842,
      declineRatePercent: 1.9,
    },
  ],
  hoursAvailableActual: 480,
  hoursAvailableMonthlySeries: [
    { periodStart: '2026-03-01', periodEnd: '2026-03-31', hours: 150 },
    { periodStart: '2026-04-01', periodEnd: '2026-04-30', hours: 160 },
    { periodStart: '2026-05-01', periodEnd: '2026-05-31', hours: 170 },
  ],
  usedProviderHoursActual: 360,
  utilizationActual: 75,
  revenuePerHourActual: 521,
  patientOppScheduledCountActual: 55,
  patientOppScheduledMonthlySeries: [
    { periodStart: '2026-03-01', periodEnd: '2026-03-31', count: 15 },
    { periodStart: '2026-04-01', periodEnd: '2026-04-30', count: 18 },
    { periodStart: '2026-05-01', periodEnd: '2026-05-31', count: 22 },
  ],
  patientOpportunityCountActual: 50,
  patientOpportunityMonthlySeries: [
    { periodStart: '2026-03-01', periodEnd: '2026-03-31', count: 12 },
    { periodStart: '2026-04-01', periodEnd: '2026-04-30', count: 15 },
    { periodStart: '2026-05-01', periodEnd: '2026-05-31', count: 23 },
  ],
  patientOppCompletedRateActual: 90.91,
  closeRateActual: 42.5,
  newPatientTpaCountActual: null,
  newPatientPrivateCountActual: null,
  bookedTpaSoldPrivateCountActual: null,
  bookedPrivateSoldTpaCountActual: null,
  tpaCloseRateActual: null,
  newPatientChannelMonthlySeries: [
    { periodStart: '2026-03-01', periodEnd: '2026-03-31', privateCount: 8, tpaCount: 2 },
    { periodStart: '2026-04-01', periodEnd: '2026-04-30', privateCount: 9, tpaCount: 3 },
    { periodStart: '2026-05-01', periodEnd: '2026-05-31', privateCount: 15, tpaCount: 5 },
  ],
  repurchaseRateActual: 37.5,
  patientTestedNotSoldCountActual: 18,
  facts: {
    newPatientCount: 42,
    newPatientCohortMonthlySeries: [
      { periodStart: '2026-03-01', periodEnd: '2026-03-31', count: 10 },
      { periodStart: '2026-04-01', periodEnd: '2026-04-30', count: 12 },
      { periodStart: '2026-05-01', periodEnd: '2026-05-31', count: 20 },
    ],
    repurchaseOppCount: 8,
    repurchaseCohortMonthlySeries: [
      { periodStart: '2026-03-01', periodEnd: '2026-03-31', count: 2 },
      { periodStart: '2026-04-01', periodEnd: '2026-04-30', count: 3 },
      { periodStart: '2026-05-01', periodEnd: '2026-05-31', count: 3 },
    ],
  },
  minutesSpentExistingActual: 50,
  existingPatientsSeenActual: 900,
  minutesSpentNewHelpedActual: 105,
  minutesSpentNewNotHelpedActual: 45,
  minutesSpentTpaHelpedActual: null,
}

const plannerActualsState = vi.hoisted(() => ({
  actuals: null as VcpPlannerActualsResponse | null,
}))

plannerActualsState.actuals = structuredClone(baseMockActuals)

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
        // Legacy VCP tools are only exposed to platform staff (home org), so the
        // signed-in actor must belong to the platform org for these routes.
        homeOrgType: 0,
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
      features: ['vcp.planner'],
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
      vcp: {
        getPlannerActuals: vi.fn(async () => plannerActualsState.actuals ?? baseMockActuals),
      },
    }),
  }
})

function renderAppAt(initialEntry: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route element={<ShellSelector />}>
              <Route path="/vcp/legacy/planner" element={<VcpLegacyPlannerRoute />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('vcp planner routes smoke', () => {
  beforeEach(() => {
    plannerActualsState.actuals = structuredClone(baseMockActuals)
  })

  it('renders VCP Planner (Legacy) with full grid, help dialog, and hydrated revenue', async () => {
    const user = userEvent.setup({ delay: null })
    renderAppAt('/vcp/legacy/planner')

    expect(screen.getByRole('heading', { name: /VCP Planner \(Legacy\)/i })).toBeInTheDocument()
    expect(screen.getByText('REVENUE')).toBeInTheDocument()
    expect(screen.getByText('REVENUE / HOUR')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /T12 \(12 months\)/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /T3 \(3 months\)/i })).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByLabelText('REVENUE')).toHaveTextContent('$250,000')
      expect(screen.getByLabelText('UNITS')).toHaveTextContent('120')
      expect(screen.getByLabelText('TPA')).toHaveTextContent('30')
      expect(screen.getByLabelText('% TPA')).toHaveTextContent('25%')
      expect(screen.getByLabelText('ATP')).toHaveTextContent('$2,500')
      expect(screen.getByLabelText('ACTIVE DATABASE')).toHaveTextContent('1,842')
      expect(screen.getByLabelText('DECLINE')).toHaveTextContent('4.2%')
      expect(screen.getByLabelText('AVAILABLE HOURS')).toHaveTextContent('480')
      expect(screen.getByLabelText('REVENUE / HOUR')).toHaveTextContent('$521')
      expect(screen.getByLabelText('TIME ON EXISTING')).toHaveTextContent('50m')
      expect(screen.getByLabelText('TIME NEW HELPED')).toHaveTextContent('1h 45m')
      expect(screen.getByLabelText('TIME NEW NOT HELPED')).toHaveTextContent('45m')
      expect(screen.getByLabelText('AV NEW')).toHaveTextContent('42')
      expect(screen.getByLabelText('REPURCHASE')).toHaveTextContent('37.5%')
      expect(screen.getByLabelText('TNS')).toHaveTextContent('18')
      expect(screen.getByText('AV NEW')).toBeInTheDocument()
      expect(screen.getByText('REPURCHASE')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /View revenue trend/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /View new patient trend/i })).toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: /View repurchase opportunity trend/i }),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: /View active database trend/i }),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: /View active database decline trend/i }),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: /View available hours trend/i }),
      ).toBeInTheDocument()
    })
    expect(screen.queryByText('ANNUAL DECLINE')).not.toBeInTheDocument()
    expect(screen.queryByText('ACTUAL')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('REVENUE')).not.toHaveAttribute('type', 'number')
    expect(screen.getAllByLabelText(/goal/i).length).toBeGreaterThanOrEqual(1)

    await user.click(screen.getByRole('button', { name: /View revenue trend/i }))
    expect(screen.getByRole('dialog', { name: /Revenue trend/i })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="chart"]')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('button', { name: /View active database trend/i }))
    expect(screen.getByRole('dialog', { name: /Active database trend/i })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="chart"]')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('button', { name: /View active database decline trend/i }))
    expect(
      screen.getByRole('dialog', { name: /Active database decline trend/i }),
    ).toBeInTheDocument()
    expect(document.querySelector('[data-slot="chart"]')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('button', { name: /View available hours trend/i }))
    expect(screen.getByRole('dialog', { name: /Available hours trend/i })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="chart"]')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('button', { name: /View new patient trend/i }))
    expect(screen.getByRole('dialog', { name: /New patient trend/i })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="chart"]')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('button', { name: /View repurchase opportunity trend/i }))
    expect(
      screen.getByRole('dialog', { name: /Repurchase opportunity trend/i }),
    ).toBeInTheDocument()
    expect(document.querySelector('[data-slot="chart"]')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('button', { name: /Help: metric data sources/i }))
    expect(screen.getByRole('dialog', { name: /Metric data sources/i })).toBeInTheDocument()
    expect(screen.getByText(/issued_at/i)).toBeInTheDocument()
  }, 15_000)

  it('allows manual repurchase entry when org hydration is unavailable', async () => {
    const user = userEvent.setup()
    plannerActualsState.actuals = {
      ...structuredClone(baseMockActuals),
      repurchaseRateActual: null,
    }
    renderAppAt('/vcp/legacy/planner')

    await waitFor(() => {
      expect(screen.getByLabelText('REPURCHASE')).toHaveAttribute('type', 'number')
      expect(screen.getByLabelText('REPURCHASE: org data unavailable')).toBeInTheDocument()
    })

    await user.clear(screen.getByLabelText('REPURCHASE'))
    await user.type(screen.getByLabelText('REPURCHASE'), '8')

    await waitFor(() => {
      expect(screen.getByLabelText('REPURCHASE')).toHaveValue(8)
    })
  })
})
