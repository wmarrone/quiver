import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import AcquisitionDealOverviewRoute from '@/routes/acquisitions/[slug]'
import type { AcquisitionDealDetail } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const DEAL: AcquisitionDealDetail = {
  slug: 'dealmp1',
  codename: 'Cedar',
  legalName: 'Cedar Hearing LLC',
  dba: null,
  sourceChannel: null,
  brokerName: null,
  brokerCompany: null,
  brokerEmail: null,
  brokerUmbrellaNda: 'unknown',
  sourcedBy: null,
  sourcedOn: null,
  ownerName: 'Pat',
  locationCount: 1,
  states: ['OH'],
  ownershipType: null,
  initiationTag: 'they_initiated',
  primarySellerContactName: null,
  primarySellerContactRole: null,
  primarySellerContactEmail: null,
  notes: null,
  ndaCoverage: 'none',
  ndaSigned: 'no',
  ndaSignedOn: null,
  ndaRequesting: false,
  loiSigned: 'no',
  loiSignedOn: null,
  rofrDisposition: 'unknown',
  stage: 'market_participant',
  status: 'active',
  passedDeadReason: null,
  revisit: false,
  apexInvited: false,
  apexInviteUrl: null,
  stageChangedAt: null,
  stageChangedByUserSlug: null,
  stageChangedByName: null,
  rofrs: [],
  ddSteps: [],
  createdAt: '2026-09-01T00:00:00.000Z',
  updatedAt: '2026-09-01T00:00:00.000Z',
}

const setStatus = vi.fn(async () => ({ ...DEAL, status: 'closed' as const }))

vi.mock('@/providers/ApiClientProvider', async () => {
  const actual = await vi.importActual<typeof ApiClientProviderModule>(
    '@/providers/ApiClientProvider',
  )
  return {
    ...actual,
    useApiClient: () => ({
      acquisition: {
        getDeal: vi.fn(async () => DEAL),
        setStatus,
        advance: vi.fn(),
        moveBack: vi.fn(),
        patchDeal: vi.fn(),
        addRofr: vi.fn(),
        patchRofr: vi.fn(),
        patchDdStep: vi.fn(),
        inviteApex: vi.fn(),
        revokeApex: vi.fn(),
      },
    }),
  }
})

function renderOverview() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <ApiClientProvider baseUrl={testApiBase}>
        <MemoryRouter initialEntries={['/acquisitions/dealmp1']}>
          <Routes>
            <Route path="/acquisitions/:slug" element={<AcquisitionDealOverviewRoute />} />
          </Routes>
        </MemoryRouter>
      </ApiClientProvider>
    </QueryClientProvider>,
  )
}

describe('acquisition deal overview Closed control', () => {
  it('offers Mark Closed at Market Participant and calls setStatus(closed)', async () => {
    renderOverview()
    const button = await screen.findByRole('button', { name: 'Mark Closed' })
    expect(button).toBeEnabled()
    expect(screen.getByText(/Entering the Close column does not flip it/i)).toBeInTheDocument()
    await userEvent.click(button)
    await waitFor(() => {
      expect(setStatus).toHaveBeenCalledWith('dealmp1', { status: 'closed' })
    })
  })
})
