import { AppointmentTypeMappingAdmin } from '@/components/appointment-types/AppointmentTypeMappingAdmin'
import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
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

vi.mock('@/components/reporting/RptPatientCohortRefreshCard', () => ({
  RptPatientCohortRefreshCard: () => null,
  usePatientCohortFullRefresh: () => ({
    refreshFromEarliestData: vi.fn(),
    isPending: false,
    rebuildRange: undefined,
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
