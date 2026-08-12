import { FeeMappingAdmin } from '@/components/fee-mappings/FeeMappingAdmin'
import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const feeMocks = vi.hoisted(() => ({
  listFeeMappings: vi.fn(),
  putFeeMapping: vi.fn(),
}))

vi.mock('@/providers/ApiClientProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClientProviderModule>()
  return {
    ...actual,
    useApiClient: () => ({
      cdr: {
        listFeeMappings: feeMocks.listFeeMappings,
        putFeeMapping: feeMocks.putFeeMapping,
      },
    }),
  }
})

function renderAdmin(path = '/fee-mappings', routePath = '/fee-mappings') {
  feeMocks.listFeeMappings.mockReset()
  feeMocks.putFeeMapping.mockReset()
  feeMocks.listFeeMappings.mockResolvedValue({
    rows: [
      {
        description: 'TH Premium Select Fitting Fee',
        feeRole: null,
        lineCount: 22,
        totalAmountCents: 1760000,
        avgAmountCents: 80000,
      },
      {
        description: 'Hear.com Diagnostic Audiogram',
        feeRole: 'tpa_testing_fee',
        lineCount: 84,
        totalAmountCents: 713900,
        avgAmountCents: 8500,
      },
    ],
    mappedCount: 1,
    totalCount: 2,
  })
  feeMocks.putFeeMapping.mockImplementation(
    async (body: { description: string; feeRole: string | null }) => ({
      description: body.description,
      feeRole: body.feeRole,
      lineCount: 22,
      totalAmountCents: 1760000,
      avgAmountCents: 80000,
    }),
  )

  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  return render(
    <MemoryRouter initialEntries={[path]}>
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <Routes>
            <Route path={routePath} element={<FeeMappingAdmin />} />
          </Routes>
        </QueryClientProvider>
      </ApiClientProvider>
    </MemoryRouter>,
  )
}

describe('FeeMappingAdmin', () => {
  it('renders FEE descriptions and updates a role', async () => {
    const user = userEvent.setup()
    renderAdmin()

    await waitFor(() => {
      expect(screen.getByText('TH Premium Select Fitting Fee')).toBeInTheDocument()
    })
    expect(screen.getByText('Hear.com Diagnostic Audiogram')).toBeInTheDocument()
    expect(screen.getByText('1 of 2 mapped')).toBeInTheDocument()

    await user.click(
      screen.getByRole('combobox', { name: 'Role for TH Premium Select Fitting Fee' }),
    )
    await user.click(await screen.findByRole('option', { name: 'TPA fitting fee' }))

    await waitFor(() => {
      expect(feeMocks.putFeeMapping).toHaveBeenCalledWith(
        {
          description: 'TH Premium Select Fitting Fee',
          feeRole: 'tpa_fitting_fee',
        },
        undefined,
      )
    })
  })

  it('sends X-Org-Context when mounted under the platform org route', async () => {
    renderAdmin('/admin/orgs/acme-practice/fee-mappings', '/admin/orgs/:slug/fee-mappings')

    await waitFor(() => {
      expect(screen.getByText('TH Premium Select Fitting Fee')).toBeInTheDocument()
    })
    expect(feeMocks.listFeeMappings).toHaveBeenCalledWith('acme-practice')
  })

  it('maps multiple selected rows to the same role', async () => {
    const user = userEvent.setup()
    renderAdmin()

    await waitFor(() => {
      expect(screen.getByText('TH Premium Select Fitting Fee')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('checkbox', { name: 'Select all fee descriptions' }))
    expect(screen.getByText('2 selected')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Apply role to selected' }))
    await user.click(await screen.findByRole('option', { name: 'TPA fitting fee' }))

    await waitFor(() => {
      expect(feeMocks.putFeeMapping).toHaveBeenCalledWith(
        {
          description: 'TH Premium Select Fitting Fee',
          feeRole: 'tpa_fitting_fee',
        },
        undefined,
      )
      expect(feeMocks.putFeeMapping).toHaveBeenCalledWith(
        {
          description: 'Hear.com Diagnostic Audiogram',
          feeRole: 'tpa_fitting_fee',
        },
        undefined,
      )
    })
  })
})
