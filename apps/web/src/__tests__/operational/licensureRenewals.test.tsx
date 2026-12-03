import OperationalLicensureRoute from '@/routes/operational/licensure'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const server = setupServer(
  http.get(`${testApiBase}/auth/session`, () =>
    HttpResponse.json({
      principal: {
        id: 1,
        slug: 'mgr1',
        email: 'mgr@example.test',
        firstName: 'Dana',
        lastName: 'Manager',
        orgId: 10,
        orgSlug: 'acme',
        orgName: 'Acme Hearing',
        orgType: 2,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: false,
        homeUserId: 1,
        homeOrgId: 10,
        homeOrgType: 2,
        homeIsAdmin: true,
      },
    }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const fixedSummary = {
  expiredOrOverdue: 2,
  dueWithin14Days: 1,
  dueWithin30Days: 3,
  dueWithin90Days: 4,
}

const txItem = {
  slug: 'lic1',
  userSlug: 'prov1',
  providerFirstName: 'Alex',
  providerLastName: 'Audiologist',
  practices: [{ slug: 'acme', name: 'Acme Hearing' }],
  locations: [{ slug: 'loc1', name: 'Main Clinic', ownerOrgSlug: 'acme' }],
  state: 'TX',
  licenseType: 'audiologist',
  licenseTypeUnknown: null,
  licenseNumber: 'TX-AUD-100',
  issuingAuthority: 'TDLR',
  issuedOn: '2024-01-01',
  expiresOn: '2026-12-10',
  renewsOn: null,
  status: 'active',
  dueDate: '2026-12-10',
  daysUntil: 9,
  severity: 'critical',
}

const coItem = {
  slug: 'lic2',
  userSlug: 'prov2',
  providerFirstName: 'Morgan',
  providerLastName: 'Dispenser',
  practices: [{ slug: 'beacon', name: 'Beacon Audiology' }],
  locations: [{ slug: 'loc2', name: 'North Clinic', ownerOrgSlug: 'beacon' }],
  state: 'CO',
  licenseType: 'hearing_aid_dispenser',
  licenseTypeUnknown: null,
  licenseNumber: 'CO-HAD-200',
  issuingAuthority: 'DORA',
  issuedOn: '2024-01-01',
  expiresOn: '2027-02-15',
  renewsOn: null,
  status: 'active',
  dueDate: '2027-02-15',
  daysUntil: 75,
  severity: 'info',
}

describe('OperationalLicensureRoute (QVR-152-WEB-03)', () => {
  it('renders 4-bucket summary KPI cards, provider-name search placeholder, and keeps KPI strip fixed when renewal window changes', async () => {
    const user = userEvent.setup()
    const seenWindows: string[] = []

    server.use(
      http.get(`${testApiBase}/api/staff/licenses`, ({ request }) => {
        const u = new URL(request.url)
        const win = u.searchParams.get('windowDays') ?? '90'
        seenWindows.push(win)
        return HttpResponse.json({
          items: win === '30' ? [txItem] : [txItem, coItem],
          summary: fixedSummary,
          filterOptions: {
            practices: [
              { slug: 'acme', name: 'Acme Hearing' },
              { slug: 'beacon', name: 'Beacon Audiology' },
            ],
            locations: [
              { slug: 'loc1', name: 'Main Clinic', ownerOrgSlug: 'acme' },
              { slug: 'loc2', name: 'North Clinic', ownerOrgSlug: 'beacon' },
            ],
            states: ['CO', 'TX'],
          },
        })
      }),
    )

    renderWithProviders(<OperationalLicensureRoute />, {
      initialEntries: ['/operational/licensure'],
      path: '/operational/licensure',
    })

    expect(await screen.findByText('Expired / Overdue')).toBeInTheDocument()
    expect(screen.getByText('Due in 0–14 days')).toBeInTheDocument()
    expect(screen.getByText('Due in 15–30 days')).toBeInTheDocument()
    expect(screen.getByText('Due in 31–90 days')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Search by provider name…')).toBeInTheDocument()

    const link = screen.getByRole('link', { name: 'Alex Audiologist' })
    expect(link).toHaveAttribute('href', '/operational/staff/prov1')
    expect(screen.getByText('TX-AUD-100')).toBeInTheDocument()
    expect(screen.getByText('CO-HAD-200')).toBeInTheDocument()

    // Switch renewal window from 90 to 30: rows narrow, KPI strip numbers remain fixed (2, 1, 3, 4)
    await user.click(screen.getByRole('combobox', { name: 'Renewal window' }))
    await user.click(screen.getByRole('option', { name: 'Due within 30 days' }))

    await waitFor(() => {
      expect(seenWindows).toContain('30')
      expect(screen.queryByText('CO-HAD-200')).not.toBeInTheDocument()
    })
    expect(screen.getByText('TX-AUD-100')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('1')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('4')).toBeInTheDocument()
  })

  it('passes search, state, practice, and location filters to /api/staff/licenses', async () => {
    const user = userEvent.setup()
    let lastParams: Record<string, string | null> = {}

    server.use(
      http.get(`${testApiBase}/api/staff/licenses`, ({ request }) => {
        const u = new URL(request.url)
        lastParams = {
          windowDays: u.searchParams.get('windowDays'),
          q: u.searchParams.get('q'),
          state: u.searchParams.get('state'),
          practiceSlug: u.searchParams.get('practiceSlug'),
          locationSlug: u.searchParams.get('locationSlug'),
        }
        return HttpResponse.json({
          items: [txItem],
          summary: fixedSummary,
          filterOptions: {
            practices: [
              { slug: 'acme', name: 'Acme Hearing' },
              { slug: 'beacon', name: 'Beacon Audiology' },
            ],
            locations: [
              { slug: 'loc1', name: 'Main Clinic', ownerOrgSlug: 'acme' },
              { slug: 'loc2', name: 'North Clinic', ownerOrgSlug: 'beacon' },
            ],
            states: ['CO', 'TX'],
          },
        })
      }),
    )

    renderWithProviders(<OperationalLicensureRoute />, {
      initialEntries: ['/operational/licensure'],
      path: '/operational/licensure',
    })

    await screen.findByText('TX-AUD-100')

    await user.type(screen.getByPlaceholderText('Search by provider name…'), 'Alex')
    await user.click(screen.getByRole('combobox', { name: 'Filter by state' }))
    await user.click(screen.getByRole('option', { name: 'TX' }))
    await user.click(screen.getByRole('combobox', { name: 'Filter by practice' }))
    await user.click(screen.getByRole('option', { name: 'Beacon Audiology' }))
    await user.click(screen.getByRole('combobox', { name: 'Filter by location' }))
    await user.click(screen.getByRole('option', { name: 'Main Clinic' }))

    await waitFor(() => {
      expect(lastParams).toEqual({
        windowDays: '90',
        q: 'Alex',
        state: 'TX',
        practiceSlug: 'beacon',
        locationSlug: 'loc1',
      })
    })
  })

  it('renders empty state when renewals queue has no matches', async () => {
    server.use(
      http.get(`${testApiBase}/api/staff/licenses`, () =>
        HttpResponse.json({
          items: [],
          summary: {
            expiredOrOverdue: 0,
            dueWithin14Days: 0,
            dueWithin30Days: 0,
            dueWithin90Days: 0,
          },
          filterOptions: { practices: [], locations: [], states: [] },
        }),
      ),
    )

    renderWithProviders(<OperationalLicensureRoute />, {
      initialEntries: ['/operational/licensure'],
      path: '/operational/licensure',
    })

    expect(await screen.findByText('No matching state licenses')).toBeInTheDocument()
  })

  it('renders error state when renewals request fails', async () => {
    server.use(
      http.get(`${testApiBase}/api/staff/licenses`, () =>
        HttpResponse.json({ title: 'Error' }, { status: 500 }),
      ),
    )

    renderWithProviders(<OperationalLicensureRoute />, {
      initialEntries: ['/operational/licensure'],
      path: '/operational/licensure',
    })

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })
})
