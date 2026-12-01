import OperationalLicensureRoute from '@/routes/operational/licensure'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen, waitFor } from '@testing-library/react'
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

describe('OperationalLicensureRoute (QVR-152-WEB-03)', () => {
  it('renders 4-bucket summary KPI cards and renewals table rows', async () => {
    server.use(
      http.get(`${testApiBase}/api/staff/licenses`, ({ request }) => {
        const u = new URL(request.url)
        expect(u.searchParams.get('windowDays')).toBe('90')
        return HttpResponse.json({
          items: [
            {
              slug: 'lic1',
              userSlug: 'prov1',
              providerFirstName: 'Alex',
              providerLastName: 'Audiologist',
              practices: [{ slug: 'acme', name: 'Acme Hearing' }],
              locations: [],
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
            },
          ],
          summary: {
            expiredOrOverdue: 2,
            dueWithin14Days: 1,
            dueWithin30Days: 3,
            dueWithin90Days: 4,
          },
          filterOptions: {
            practices: [{ slug: 'acme', name: 'Acme Hearing' }],
            locations: [],
            states: ['TX'],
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

    const link = screen.getByRole('link', { name: 'Alex Audiologist' })
    expect(link).toHaveAttribute('href', '/operational/staff/prov1')
    expect(screen.getByText('TX-AUD-100')).toBeInTheDocument()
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
