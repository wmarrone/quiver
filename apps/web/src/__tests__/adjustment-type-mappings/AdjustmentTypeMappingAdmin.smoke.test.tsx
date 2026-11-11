import { AdjustmentTypeMappingAdmin } from '@/components/adjustment-type-mappings/AdjustmentTypeMappingAdmin'
import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  listAdjustmentTypeMappings: vi.fn(),
}))

vi.mock('@/providers/ApiClientProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClientProviderModule>()
  return {
    ...actual,
    useApiClient: () => ({
      cdr: {
        listAdjustmentTypeMappings: mocks.listAdjustmentTypeMappings,
        putAdjustmentTypeMapping: vi.fn(),
        deleteAdjustmentTypeMapping: vi.fn(),
      },
    }),
  }
})

function renderAdmin() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <MemoryRouter>
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <AdjustmentTypeMappingAdmin />
        </QueryClientProvider>
      </ApiClientProvider>
    </MemoryRouter>,
  )
}

describe('AdjustmentTypeMappingAdmin', () => {
  it('shows the Other count and a sample as plain text', async () => {
    mocks.listAdjustmentTypeMappings.mockResolvedValue({
      rows: [
        {
          adjustmentType: 'SAMPLE_ADJ_TYPE_A',
          role: null,
          slug: null,
          rowCount: 2,
          totalAmountCents: -500,
          lastSeenMonth: '2026-04',
          example: 'Synthetic courtesy note',
        },
      ],
      mappedCount: 0,
      totalCount: 1,
      unmappedCount: 1,
      unmappedAmountCents: -500,
      noTypeCount: 0,
      noTypeAmountCents: 0,
      otherTypeCount: 1,
      currentRevision: 1,
      recomputedRevision: 0,
    })
    renderAdmin()
    expect(await screen.findByText(/1 type is Other/)).toBeInTheDocument()
    expect(screen.getByText('Recalculating history…')).toBeInTheDocument()
    expect(screen.getByText('Synthetic courtesy note')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: /Type/ })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Role for SAMPLE_ADJ_TYPE_A' })).toBeInTheDocument()
    expect(screen.getByText('-$5.00')).toBeInTheDocument()
  })

  it('shows the empty population', async () => {
    mocks.listAdjustmentTypeMappings.mockResolvedValue({
      rows: [],
      mappedCount: 0,
      totalCount: 0,
      unmappedCount: 0,
      unmappedAmountCents: 0,
      noTypeCount: 0,
      noTypeAmountCents: 0,
      otherTypeCount: 0,
      currentRevision: 0,
      recomputedRevision: 0,
    })
    renderAdmin()
    expect(
      await screen.findByText(/No adjustment types are in the netting population/),
    ).toBeInTheDocument()
  })

  it('shows an error when the list fails', async () => {
    mocks.listAdjustmentTypeMappings.mockRejectedValue(new Error('down'))
    renderAdmin()
    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument()
  })
})
