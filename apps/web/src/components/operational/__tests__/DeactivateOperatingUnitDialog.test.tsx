import { DeactivateOperatingUnitDialog } from '@/components/operational/DeactivateOperatingUnitDialog'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { OperatingUnitResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

const unit: OperatingUnitResponse = {
  id: 1,
  slug: 'north',
  orgId: 1,
  ownerOrgSlug: 'hub',
  ownerName: 'Hub',
  ownerEhrSystem: null,
  ownerEhrPracticeId: null,
  name: 'North',
  code: null,
  kind: 'leaf',
  memberLeafUnits: [],
  memberLocations: [],
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

describe('DeactivateOperatingUnitDialog', () => {
  it('says members stay active and unit-limited people lose access (QVR-113-AC2c)', () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <DeactivateOperatingUnitDialog unit={unit} open onOpenChange={() => {}} />
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )

    expect(
      screen.getByText(
        /People whose non-clinical access is limited to this unit lose access to these locations/i,
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/needing an operating unit/i)).toBeNull()
    expect(
      screen.getByText(/Any VCP plan units bound to this operating unit become unbound/i),
    ).toBeInTheDocument()
  })
})
