import { testApiBase } from '@/__tests__/test-utils'
import { InvoiceLedgerPage } from '@/components/financial/InvoiceLedgerPage'
import { formatDate } from '@/lib/format'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const { mockSessionQuery, mockActiveOrgName, mockOrgContext, mockFeatureAccess, mockDownloadCsv } =
  vi.hoisted(() => ({
    mockSessionQuery: vi.fn(),
    mockActiveOrgName: vi.fn(),
    mockOrgContext: vi.fn(() => ({ xOrgContext: undefined })),
    mockFeatureAccess: vi.fn(),
    mockDownloadCsv: vi.fn(),
  }))

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => mockSessionQuery(),
}))

vi.mock('@/hooks/useActiveOrgName', () => ({
  useActiveOrgName: () => mockActiveOrgName(),
}))

vi.mock('@/hooks/useOrgContext', () => ({
  useOrgContext: () => mockOrgContext(),
  useAdminOrgContext: () => mockOrgContext(),
}))

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: () => mockFeatureAccess(),
}))

vi.mock('@/lib/financial/ledgerCsv', () => ({
  downloadLedgerCsv: (...args: unknown[]) => mockDownloadCsv(...args),
}))

let ledgerHits = 0

const server = setupServer(
  http.get(`${testApiBase}/api/financial/practice/ledger`, ({ request }) => {
    ledgerHits += 1
    const url = new URL(request.url)
    expect(url.searchParams.get('kind')).toBe('invoiced')
    return HttpResponse.json({
      view: 'practice',
      kind: 'invoiced',
      items: [
        {
          slug: 'inv-1',
          invoiceSlug: 'inv-1',
          ehrId: 'SALE-1001',
          patientSlug: 'pat-1',
          patientDisplayName: 'Ada Lovelace',
          locationSlug: 'main',
          locationName: 'Main Clinic',
          unattributed: false,
          amountCents: '1000',
          relatedPaymentCents: '0',
          relatedAdjustmentCents: '0',
          issuedAt: '2026-09-02T12:00:00.000Z',
          metricAt: '2026-09-02T12:00:00.000Z',
          sunoUrl: null,
          children: [
            {
              slug: 'line-1',
              kind: 'line',
              description: 'Phonak Audeo Sphere',
              amountCents: '600',
              metricAt: '2026-09-02T12:00:00.000Z',
            },
            {
              slug: 'line-2',
              kind: 'line',
              description: 'Receiver 4.0',
              amountCents: '400',
              metricAt: '2026-09-02T12:00:00.000Z',
            },
          ],
        },
      ],
      page: 1,
      pageSize: 25,
      total: 1,
    })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  ledgerHits = 0
  mockDownloadCsv.mockReset()
})
afterAll(() => server.close())

function renderLedger(path = '/financial/practice/invoiced') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/financial/practice/:metric" element={<InvoiceLedgerPage view="practice" />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('invoice ledger page', () => {
  it('loads the PHI ledger via the financial client, not CDR invoices', async () => {
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockFeatureAccess.mockReturnValue({
      data: { features: ['cdr.clinical-review.read'], decisions: {} },
      isLoading: false,
    })
    mockSessionQuery.mockReturnValue({
      data: {
        principal: {
          id: 1,
          slug: 'user-1',
          email: 'a@b.com',
          firstName: 'A',
          lastName: 'B',
          orgId: 10,
          orgSlug: 'practice-org',
          orgType: 2,
          isAdmin: true,
          isProvider: false,
          cognitoSub: null,
          canAccessPhi: true,
          homeUserId: 1,
          homeOrgId: 10,
          homeOrgType: 2,
          homeIsAdmin: true,
        },
        impersonation: null,
      },
      isLoading: false,
      isError: false,
    })

    renderLedger()

    expect(await screen.findByRole('heading', { name: /Invoiced invoices/i })).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText('Ada Lovelace')).toBeInTheDocument()
    })
    expect(screen.getByRole('link', { name: 'SALE-1001' })).toHaveAttribute(
      'href',
      '/clinical-review/invoices/inv-1',
    )
    expect(screen.queryByText('inv-1')).not.toBeInTheDocument()
    expect(screen.getByText(formatDate('2026-09-02T12:00:00.000Z'))).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Show 2 lines/i }))
    expect(screen.getByText(/Phonak Audeo Sphere/)).toBeInTheDocument()
    expect(screen.getByText(/Receiver 4.0/)).toBeInTheDocument()
    expect(screen.queryByText(/^line:/i)).not.toBeInTheDocument()
    expect(ledgerHits).toBe(1)
    expect(screen.getByRole('button', { name: /download csv/i })).toBeInTheDocument()
  })

  it('loads the billing-queue ledger via kind=billing-queue, not CDR invoices', async () => {
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockFeatureAccess.mockReturnValue({
      data: { features: ['cdr.clinical-review.read'], decisions: {} },
      isLoading: false,
    })
    mockSessionQuery.mockReturnValue({
      data: {
        principal: {
          id: 1,
          slug: 'user-1',
          email: 'a@b.com',
          firstName: 'A',
          lastName: 'B',
          orgId: 10,
          orgSlug: 'practice-org',
          orgType: 2,
          isAdmin: true,
          isProvider: false,
          cognitoSub: null,
          canAccessPhi: true,
          homeUserId: 1,
          homeOrgId: 10,
          homeOrgType: 2,
          homeIsAdmin: true,
        },
        impersonation: null,
      },
      isLoading: false,
      isError: false,
    })

    server.use(
      http.get(`${testApiBase}/api/financial/practice/ledger`, ({ request }) => {
        ledgerHits += 1
        const url = new URL(request.url)
        expect(url.searchParams.get('kind')).toBe('billing-queue')
        return HttpResponse.json({
          view: 'practice',
          kind: 'billing-queue',
          items: [
            {
              slug: 'inv-q',
              invoiceSlug: 'inv-q',
              ehrId: 'SALE-2002',
              patientSlug: 'pat-2',
              patientDisplayName: 'Grace Hopper',
              locationSlug: 'main',
              locationName: 'Main Clinic',
              unattributed: false,
              amountCents: '2500',
              relatedPaymentCents: '0',
              relatedAdjustmentCents: '0',
              issuedAt: '2026-08-20T12:00:00.000Z',
              metricAt: '2026-08-20T12:00:00.000Z',
              sunoUrl: null,
              children: [],
            },
          ],
          page: 1,
          pageSize: 25,
          total: 1,
        })
      }),
    )

    renderLedger('/financial/practice/billing-queue')

    expect(await screen.findByRole('heading', { name: /Billing queue invoices/i })).toBeInTheDocument()
    expect(
      screen.getByText(/Sales still ready to bill or in billing/i),
    ).toBeInTheDocument()
    expect(screen.queryByText(/month-to-date card, grouped by invoice/i)).not.toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText('Grace Hopper')).toBeInTheDocument()
    })
    expect(screen.getByRole('link', { name: 'SALE-2002' })).toHaveAttribute(
      'href',
      '/clinical-review/invoices/inv-q',
    )
    expect(screen.queryByText('inv-q')).not.toBeInTheDocument()
    expect(ledgerHits).toBe(1)
  })

  it('requests limit=all when All is selected in rows per page', async () => {
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockFeatureAccess.mockReturnValue({
      data: { features: ['cdr.clinical-review.read'], decisions: {} },
      isLoading: false,
    })
    mockSessionQuery.mockReturnValue({
      data: {
        principal: {
          id: 1,
          slug: 'user-1',
          email: 'a@b.com',
          firstName: 'A',
          lastName: 'B',
          orgId: 10,
          orgSlug: 'practice-org',
          orgType: 2,
          isAdmin: true,
          isProvider: false,
          cognitoSub: null,
          canAccessPhi: true,
          homeUserId: 1,
          homeOrgId: 10,
          homeOrgType: 2,
          homeIsAdmin: true,
        },
        impersonation: null,
      },
      isLoading: false,
      isError: false,
    })

    const limits: Array<string | null> = []
    server.use(
      http.get(`${testApiBase}/api/financial/practice/ledger`, ({ request }) => {
        const url = new URL(request.url)
        limits.push(url.searchParams.get('limit'))
        return HttpResponse.json({
          view: 'practice',
          kind: 'invoiced',
          items: [
            {
              slug: 'inv-1',
              invoiceSlug: 'inv-1',
              ehrId: 'SALE-1001',
              patientSlug: 'pat-1',
              patientDisplayName: 'Ada Lovelace',
              locationSlug: 'main',
              locationName: 'Main Clinic',
              unattributed: false,
              amountCents: '1000',
              relatedPaymentCents: '0',
              relatedAdjustmentCents: '0',
              issuedAt: '2026-09-02T12:00:00.000Z',
              metricAt: '2026-09-02T12:00:00.000Z',
              sunoUrl: null,
              children: [],
            },
          ],
          page: 1,
          pageSize: url.searchParams.get('limit') === 'all' ? 1 : 25,
          total: 1,
        })
      }),
    )

    renderLedger()
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Rows per page'))
    await userEvent.click(await screen.findByRole('option', { name: 'All' }))
    await waitFor(() => {
      expect(limits).toContain('all')
    })
  })

  it('downloads the full matching set, not the current page', async () => {
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockFeatureAccess.mockReturnValue({
      data: { features: ['cdr.clinical-review.read'], decisions: {} },
      isLoading: false,
    })
    mockSessionQuery.mockReturnValue({
      data: {
        principal: {
          id: 1,
          slug: 'user-1',
          email: 'a@b.com',
          firstName: 'A',
          lastName: 'B',
          orgId: 10,
          orgSlug: 'practice-org',
          orgType: 2,
          isAdmin: true,
          isProvider: false,
          cognitoSub: null,
          canAccessPhi: true,
          homeUserId: 1,
          homeOrgId: 10,
          homeOrgType: 2,
          homeIsAdmin: true,
        },
        impersonation: null,
      },
      isLoading: false,
      isError: false,
    })

    const limits: Array<string | null> = []
    server.use(
      http.get(`${testApiBase}/api/financial/practice/ledger`, ({ request }) => {
        const url = new URL(request.url)
        const limit = url.searchParams.get('limit')
        limits.push(limit)
        const first = {
          slug: 'inv-1',
          invoiceSlug: 'inv-1',
          ehrId: 'SALE-1001',
          patientSlug: 'pat-1',
          patientDisplayName: 'Ada Lovelace',
          locationSlug: 'main',
          locationName: 'Main Clinic',
          unattributed: false,
          amountCents: '1000',
          relatedPaymentCents: '0',
          relatedAdjustmentCents: '0',
          issuedAt: '2026-09-02T12:00:00.000Z',
          metricAt: '2026-09-02T12:00:00.000Z',
          sunoUrl: null,
          children: [],
        }
        const second = {
          ...first,
          slug: 'inv-2',
          invoiceSlug: 'inv-2',
          ehrId: 'SALE-1002',
          patientSlug: 'pat-2',
          patientDisplayName: 'Grace Hopper',
        }
        return HttpResponse.json({
          view: 'practice',
          kind: 'invoiced',
          items: limit === 'all' ? [first, second] : [first],
          page: 1,
          pageSize: limit === 'all' ? 2 : 25,
          total: 2,
        })
      }),
    )

    renderLedger()
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument()
    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /download csv/i }))
    await waitFor(() => {
      expect(limits).toContain('all')
      expect(mockDownloadCsv).toHaveBeenCalled()
    })
    const downloaded = mockDownloadCsv.mock.calls[0] as [string, Array<{ ehrId: string }>]
    expect(downloaded[0]).toBe('invoiced')
    expect(downloaded[1].map((r) => r.ehrId)).toEqual(['SALE-1001', 'SALE-1002'])
  })
})
