import { testApiBase } from '@/__tests__/test-utils'
import { PracticeFinancialDashboard } from '@/components/financial/PracticeFinancialDashboard'
import { PortfolioFinancialDashboard } from '@/components/financial/PortfolioFinancialDashboard'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const { mockSessionQuery, mockActiveOrgName, mockOrgContext } = vi.hoisted(() => ({
  mockSessionQuery: vi.fn(),
  mockActiveOrgName: vi.fn(),
  mockOrgContext: vi.fn(() => ({ xOrgContext: undefined })),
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

const monthToDate = {
  view: 'practice',
  asOf: '2026-09-14T19:00:00.000Z',
  year: 2026,
  month: 9,
  totals: {
    invoicedCents: '10000',
    deliveredCents: '8000',
    deliveredUnverifiedCents: '500',
    collectedCents: '6000',
    adjustmentCents: '100',
    draftPaymentsCents: '1500',
    refundsCents: '400',
  },
  locations: [
    {
      locationSlug: 'main',
      locationName: 'Main Clinic',
      unattributed: false,
      timeZone: 'America/Chicago',
      invoicedCents: '10000',
      deliveredCents: '8000',
      deliveredUnverifiedCents: '500',
      collectedCents: '6000',
      adjustmentCents: '100',
    },
  ],
  nodes: [
    {
      id: 'practice:arrow',
      parentId: null,
      kind: 'practice',
      slug: 'arrow',
      name: 'Arrow Audiology',
      unattributed: false,
      timeZone: null,
      invoicedCents: '10000',
      deliveredCents: '8000',
      deliveredUnverifiedCents: '500',
      collectedCents: '6000',
      adjustmentCents: '100',
    },
    {
      id: 'ou:north',
      parentId: 'practice:arrow',
      kind: 'operating_unit',
      slug: 'north',
      name: 'North',
      unattributed: false,
      timeZone: null,
      invoicedCents: '10000',
      deliveredCents: '8000',
      deliveredUnverifiedCents: '500',
      collectedCents: '6000',
      adjustmentCents: '100',
    },
    {
      id: 'loc:main',
      parentId: 'ou:north',
      kind: 'location',
      slug: 'main',
      name: 'Main Clinic',
      unattributed: false,
      timeZone: 'America/Chicago',
      invoicedCents: '10000',
      deliveredCents: '8000',
      deliveredUnverifiedCents: '500',
      collectedCents: '6000',
      adjustmentCents: '100',
    },
  ],
  daily: [
    {
      date: '2026-09-01',
      invoicedCents: '4000',
      deliveredCents: '3000',
      deliveredUnverifiedCents: '0',
      collectedCents: '2000',
      adjustmentCents: '0',
    },
    {
      date: '2026-09-14',
      invoicedCents: '6000',
      deliveredCents: '5000',
      deliveredUnverifiedCents: '500',
      collectedCents: '4000',
      adjustmentCents: '100',
    },
  ],
  freshness: {
    lastSyncAt: '2026-09-14T08:00:00.000Z',
    lastBillingImportAt: '2026-09-14T07:00:00.000Z',
    source: 'harvest',
  },
}

const forecast = {
  view: 'practice',
  asOf: '2026-09-14T19:00:00.000Z',
  opportunityVisits: [],
  billingQueue: [],
  upcomingInvoiced: [],
}

let practiceWorklistHits = 0
let portfolioWorklistHits = 0
let lastPortfolioMonthToDateUrl: string | null = null
let lastPortfolioForecastUrl: string | null = null

const server = setupServer(
  http.get(`${testApiBase}/api/financial/practice/month-to-date`, () =>
    HttpResponse.json({ ...monthToDate, view: 'practice' }),
  ),
  http.get(`${testApiBase}/api/financial/practice/forecast`, () =>
    HttpResponse.json({ ...forecast, view: 'practice' }),
  ),
  http.get(`${testApiBase}/api/financial/practice/worklist`, () => {
    practiceWorklistHits += 1
    return HttpResponse.json({
      view: 'practice',
      kind: 'undelivered-devices',
      items: [],
      page: 1,
      pageSize: 25,
      total: 0,
    })
  }),
  http.get(`${testApiBase}/api/financial/portfolio/month-to-date`, ({ request }) => {
    lastPortfolioMonthToDateUrl = request.url
    return HttpResponse.json({ ...monthToDate, view: 'portfolio' })
  }),
  http.get(`${testApiBase}/api/financial/portfolio/forecast`, ({ request }) => {
    lastPortfolioForecastUrl = request.url
    return HttpResponse.json({ ...forecast, view: 'portfolio' })
  }),
  http.get(`${testApiBase}/api/financial/portfolio/worklist`, () => {
    portfolioWorklistHits += 1
    return HttpResponse.json({
      view: 'portfolio',
      kind: 'undelivered-devices',
      items: [],
      page: 1,
      pageSize: 25,
      total: 0,
    })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  practiceWorklistHits = 0
  portfolioWorklistHits = 0
  lastPortfolioMonthToDateUrl = null
  lastPortfolioForecastUrl = null
})
afterAll(() => server.close())

function renderWithProviders(ui: ReactNode, initialEntries?: string[]) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

function principal(canAccessPhi: boolean) {
  return {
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
    canAccessPhi,
    homeUserId: 1,
    homeOrgId: 10,
    homeOrgType: 2,
    homeIsAdmin: true,
  }
}

describe('financial dashboard routes smoke', () => {
  it('renders practice month-to-date KPIs and hides worklists without PHI', async () => {
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockSessionQuery.mockReturnValue({
      data: { principal: principal(false), impersonation: null },
      isLoading: false,
      isError: false,
    })

    renderWithProviders(<PracticeFinancialDashboard />)

    expect(
      await screen.findByRole('heading', { name: /September 2026 month-to-date/i }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByText('$100.00').length).toBeGreaterThan(0)
    })
    expect(screen.getByText('Arrow Audiology')).toBeInTheDocument()
    expect(screen.getByText('North')).toBeInTheDocument()
    expect(screen.getByText('Main Clinic')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Triage worklists/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/Patient worklists are hidden/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /View invoices/i })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: /View draft-sale payments/i }),
    ).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /View refunds/i })).not.toBeInTheDocument()
    expect(screen.getByText(/on Draft:/)).toBeInTheDocument()
    expect(screen.getByText(/Refunded:/)).toBeInTheDocument()
    expect(screen.getByText('$15.00')).toBeInTheDocument()
    expect(screen.getByText('$4.00')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '$15.00' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '$4.00' })).not.toBeInTheDocument()
    expect(practiceWorklistHits).toBe(0)
  })

  it('opens an Invoiced help dialog that describes the service date', async () => {
    const user = userEvent.setup()
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockSessionQuery.mockReturnValue({
      data: { principal: principal(false), impersonation: null },
      isLoading: false,
      isError: false,
    })

    renderWithProviders(<PracticeFinancialDashboard />)

    expect(
      await screen.findByRole('heading', { name: /September 2026 month-to-date/i }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'What Invoiced includes' }))
    const dialog = await screen.findByRole('dialog', { name: /What Invoiced includes/i })
    expect(dialog).toHaveTextContent(/service date/i)
    expect(dialog).toHaveTextContent(/UTC calendar date/i)
    expect(dialog).toHaveTextContent(/Upcoming invoiced/i)
    expect(dialog).toHaveTextContent(/not delivered/i)
    expect(dialog).toHaveTextContent(/not cash/i)
  })

  it('opens a Collected help dialog that names draft-sale payments, refunds, and Suno file lag', async () => {
    const user = userEvent.setup()
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockSessionQuery.mockReturnValue({
      data: { principal: principal(false), impersonation: null },
      isLoading: false,
      isError: false,
    })

    renderWithProviders(<PracticeFinancialDashboard />)

    expect(
      await screen.findByRole('heading', { name: /September 2026 month-to-date/i }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'What Collected includes' }))
    const dialog = await screen.findByRole('dialog', { name: /What Collected includes/i })
    expect(dialog).toHaveTextContent(/Draft and canceled sales are omitted from this headline/)
    expect(dialog).toHaveTextContent(/Draft-sale payments/)
    expect(dialog).toHaveTextContent(/not the undelivered-devices worklist/)
    expect(dialog).toHaveTextContent(/When the sale is completed, they leave that line/)
    expect(dialog).toHaveTextContent(/Refunds \(already subtracted\)/)
    expect(dialog).toHaveTextContent(/Collected \+ Refunds \+ Draft-sale payments/)
    expect(dialog).toHaveTextContent(/nightly billing file/)
  })

  it('opens a Delivered help dialog that states net delivered is not write-offs on these deliveries', async () => {
    const user = userEvent.setup()
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockSessionQuery.mockReturnValue({
      data: { principal: principal(false), impersonation: null },
      isLoading: false,
      isError: false,
    })

    renderWithProviders(<PracticeFinancialDashboard />)

    expect(
      await screen.findByRole('heading', { name: /September 2026 month-to-date/i }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'What Delivered includes' }))
    const dialog = await screen.findByRole('dialog', { name: /What Delivered includes/i })
    expect(dialog).toHaveTextContent(/not write-offs on these deliveries/i)
  })

  it('does not fetch patient worklists when PHI is allowed', async () => {
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockSessionQuery.mockReturnValue({
      data: { principal: principal(true), impersonation: null },
      isLoading: false,
      isError: false,
    })

    renderWithProviders(<PracticeFinancialDashboard />)

    expect(
      await screen.findByRole('heading', { name: /September 2026 month-to-date/i }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByText('$100.00').length).toBeGreaterThan(0)
    })
    expect(screen.queryByRole('heading', { name: /Triage worklists/i })).not.toBeInTheDocument()
    expect(practiceWorklistHits).toBe(0)
    const invoiceLinks = screen.getAllByRole('link', { name: /View invoices/i })
    expect(invoiceLinks).toHaveLength(5)
    const hrefs = invoiceLinks.map((el) => el.getAttribute('href'))
    expect(hrefs).toContain('/financial/practice/invoiced')
    expect(hrefs).toContain('/financial/practice/delivered')
    expect(hrefs).toContain('/financial/practice/collected')
    expect(hrefs).toContain('/financial/practice/upcoming-invoiced')
    expect(hrefs).toContain('/financial/practice/billing-queue')
    expect(screen.getByRole('link', { name: 'View draft-sale payments' })).toHaveAttribute(
      'href',
      '/financial/practice/draft-payments',
    )
    expect(screen.getByRole('link', { name: 'View refunds' })).toHaveAttribute(
      'href',
      '/financial/practice/refunds',
    )
    expect(screen.getByRole('link', { name: /View appointments/i })).toHaveAttribute(
      'href',
      '/financial/practice/opportunity-visits',
    )
    expect(screen.getAllByText('$81.00').length).toBeGreaterThan(0)
  })

  it('renders portfolio KPIs without worklists when PHI is allowed', async () => {
    mockActiveOrgName.mockReturnValue('Network Org')
    mockSessionQuery.mockReturnValue({
      data: {
        principal: { ...principal(true), orgSlug: 'network-org', orgType: 1 },
        impersonation: null,
      },
      isLoading: false,
      isError: false,
    })

    renderWithProviders(<PortfolioFinancialDashboard />)

    expect(
      await screen.findByRole('heading', { name: /September 2026 month-to-date/i }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByText('$100.00').length).toBeGreaterThan(0)
    })
    expect(screen.queryByRole('heading', { name: /Triage worklists/i })).not.toBeInTheDocument()
    expect(portfolioWorklistHits).toBe(0)
    expect(screen.getByRole('link', { name: 'View Arrow Audiology' })).toHaveAttribute(
      'href',
      '/financial/portfolio?practiceSlug=arrow',
    )
    expect(screen.getAllByRole('link', { name: /View invoices/i })[0]).toHaveAttribute(
      'href',
      '/financial/portfolio/invoiced',
    )
  })

  it('does not link practice rows on the practice dashboard', async () => {
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockSessionQuery.mockReturnValue({
      data: { principal: principal(true), impersonation: null },
      isLoading: false,
      isError: false,
    })

    renderWithProviders(<PracticeFinancialDashboard />)

    expect(
      await screen.findByRole('heading', { name: /September 2026 month-to-date/i }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /View Arrow Audiology/i })).not.toBeInTheDocument()
  })

  it('scopes portfolio fetches and ledger links when practiceSlug is on the query string', async () => {
    mockActiveOrgName.mockReturnValue('Network Org')
    mockSessionQuery.mockReturnValue({
      data: {
        principal: { ...principal(true), orgSlug: 'network-org', orgType: 1 },
        impersonation: null,
      },
      isLoading: false,
      isError: false,
    })

    renderWithProviders(<PortfolioFinancialDashboard />, [
      '/financial/portfolio?practiceSlug=arrow',
    ])

    expect(
      await screen.findByRole('heading', { name: /September 2026 month-to-date/i }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(lastPortfolioMonthToDateUrl).toMatch(/practiceSlug=arrow/)
      expect(lastPortfolioForecastUrl).toMatch(/practiceSlug=arrow/)
    })
    expect(screen.getByRole('link', { name: /All practices/i })).toHaveAttribute(
      'href',
      '/financial/portfolio',
    )
    expect(screen.queryByRole('link', { name: /View Arrow Audiology/i })).not.toBeInTheDocument()
    const invoiceLinks = screen.getAllByRole('link', { name: /View invoices/i })
    const hrefs = invoiceLinks.map((el) => el.getAttribute('href'))
    expect(hrefs).toContain('/financial/portfolio/invoiced?practiceSlug=arrow')
    expect(hrefs).toContain('/financial/portfolio/upcoming-invoiced?practiceSlug=arrow')
    expect(hrefs).toContain('/financial/portfolio/billing-queue?practiceSlug=arrow')
    expect(screen.getByRole('link', { name: 'View draft-sale payments' })).toHaveAttribute(
      'href',
      '/financial/portfolio/draft-payments?practiceSlug=arrow',
    )
    expect(screen.getByRole('link', { name: 'View refunds' })).toHaveAttribute(
      'href',
      '/financial/portfolio/refunds?practiceSlug=arrow',
    )
    expect(screen.getByRole('link', { name: /View appointments/i })).toHaveAttribute(
      'href',
      '/financial/portfolio/opportunity-visits?practiceSlug=arrow',
    )
  })
})
