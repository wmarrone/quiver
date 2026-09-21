import { AppointmentTypeMappingAdmin } from '@/components/appointment-types/AppointmentTypeMappingAdmin'
import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const cdrMocks = vi.hoisted(() => ({
  listAppointmentTypeMappings: vi.fn(),
  patchAppointmentTypeMapping: vi.fn(),
}))

vi.mock('@/providers/ApiClientProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClientProviderModule>()
  return {
    ...actual,
    useApiClient: () => ({
      cdr: {
        listAppointmentTypeMappings: cdrMocks.listAppointmentTypeMappings,
        patchAppointmentTypeMapping: cdrMocks.patchAppointmentTypeMapping,
      },
    }),
  }
})

const refreshFromEarliestData = vi.fn()

vi.mock('@/components/reporting/RptPatientCohortRefreshCard', () => ({
  RptPatientCohortRefreshCard: () => null,
  usePatientCohortFullRefresh: () => ({
    refreshFromEarliestData,
    isPending: false,
    rebuildRange: undefined,
  }),
}))

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => ({
    data: { principal: { nonclinicalScopeKind: 'unrestricted' } },
  }),
}))

function renderAdmin(path: string, routePath: string) {
  cdrMocks.listAppointmentTypeMappings.mockReset()
  cdrMocks.patchAppointmentTypeMapping.mockReset()
  cdrMocks.listAppointmentTypeMappings.mockResolvedValue({
    types: [
      {
        slug: 'apt-hearing-eval',
        name: 'Hearing Evaluation',
        defaultDurationSeconds: 3600,
        quiverAppointmentTypeKey: null,
        payerChannel: null,
      },
    ],
    mappedCount: 0,
    totalCount: 1,
  })

  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  return render(
    <MemoryRouter initialEntries={[path]}>
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <Routes>
            <Route path={routePath} element={<AppointmentTypeMappingAdmin />} />
          </Routes>
        </QueryClientProvider>
      </ApiClientProvider>
    </MemoryRouter>,
  )
}

describe('AppointmentTypeMappingAdmin', () => {
  it('lists harvested types without org context on the customer route', async () => {
    renderAdmin('/appointment-types', '/appointment-types')

    await waitFor(() => {
      expect(screen.getByText('Hearing Evaluation')).toBeInTheDocument()
    })
    expect(cdrMocks.listAppointmentTypeMappings).toHaveBeenCalledWith(undefined)
  })

  it('does not open a cohort dialog after mapping a type; dirty banner and Refresh appear', async () => {
    const addEventListener = vi.spyOn(window, 'addEventListener')
    try {
    cdrMocks.patchAppointmentTypeMapping.mockResolvedValue({})
    renderAdmin('/appointment-types', '/appointment-types')
    await waitFor(() => {
      expect(screen.getByText('Hearing Evaluation')).toBeInTheDocument()
    })

    await userEvent.click(screen.getByRole('combobox', { name: 'Quiver type for Hearing Evaluation' }))
    await userEvent.click(screen.getByRole('option', { name: 'Testing' }))

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('stale')
    })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh cohorts' })).toBeInTheDocument()
    expect(addEventListener).toHaveBeenCalledWith('beforeunload', expect.any(Function))
    } finally {
      addEventListener.mockRestore()
    }
  })

  it('marks cohorts dirty when a bulk Quiver-type save only partly succeeds', async () => {
    cdrMocks.listAppointmentTypeMappings.mockResolvedValue({
      types: [
        {
          slug: 'apt-hearing-eval',
          name: 'Hearing Evaluation',
          defaultDurationSeconds: 3600,
          quiverAppointmentTypeKey: null,
          payerChannel: null,
        },
        {
          slug: 'apt-fit',
          name: 'Fitting',
          defaultDurationSeconds: 3600,
          quiverAppointmentTypeKey: null,
          payerChannel: null,
        },
      ],
      mappedCount: 0,
      totalCount: 2,
    })
    cdrMocks.patchAppointmentTypeMapping.mockImplementation(async (slug: string) => {
      if (slug === 'apt-fit') throw new Error('nope')
      return {}
    })
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <MemoryRouter initialEntries={['/appointment-types']}>
        <ApiClientProvider baseUrl={testApiBase}>
          <QueryClientProvider client={qc}>
            <Routes>
              <Route path="/appointment-types" element={<AppointmentTypeMappingAdmin />} />
            </Routes>
          </QueryClientProvider>
        </ApiClientProvider>
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.getByText('Fitting')).toBeInTheDocument()
    })
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all appointment types' }))
    await userEvent.click(screen.getByRole('combobox', { name: 'Apply Quiver type to selected' }))
    await userEvent.click(screen.getByRole('option', { name: 'Testing' }))
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('stale')
    })
  })

  it('sends X-Org-Context when mounted under the platform org route', async () => {
    renderAdmin(
      '/admin/orgs/acme-practice/appointment-types',
      '/admin/orgs/:slug/appointment-types',
    )

    await waitFor(() => {
      expect(screen.getByText('Hearing Evaluation')).toBeInTheDocument()
    })
    expect(cdrMocks.listAppointmentTypeMappings).toHaveBeenCalledWith('acme-practice')
  })
})
