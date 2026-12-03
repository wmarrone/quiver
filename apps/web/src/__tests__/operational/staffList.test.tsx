import OperationalStaffRoute from '@/routes/operational/staff'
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

describe('OperationalStaffRoute (QVR-152-WEB-02)', () => {
  it('renders providers with detail links, active count, due badge, and no email/NPI', async () => {
    server.use(
      http.get(`${testApiBase}/api/staff`, () =>
        HttpResponse.json({
          items: [
            {
              userSlug: 'prov1',
              firstName: 'Alex',
              lastName: 'Audiologist',
              practices: [{ slug: 'acme', name: 'Acme Hearing' }],
              locations: [{ slug: 'loc1', name: 'Main Clinic', ownerOrgSlug: 'acme' }],
              activeLicenseCount: 2,
              earliestDueDate: '2026-12-20',
              worstSeverity: 'warning',
            },
          ],
          filterOptions: {
            practices: [{ slug: 'acme', name: 'Acme Hearing' }],
            locations: [{ slug: 'loc1', name: 'Main Clinic', ownerOrgSlug: 'acme' }],
          },
        }),
      ),
    )

    renderWithProviders(<OperationalStaffRoute />, {
      initialEntries: ['/operational/staff'],
      path: '/operational/staff',
    })

    const link = await screen.findByRole('link', { name: 'Alex Audiologist' })
    expect(link).toHaveAttribute('href', '/operational/staff/prov1')
    expect(screen.getByText('Main Clinic')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.queryByText(/example\.test/i)).not.toBeInTheDocument()
  })

  it('passes search, practice, and location filters to /api/staff', async () => {
    const user = userEvent.setup()
    let lastParams: Record<string, string | null> = {}

    server.use(
      http.get(`${testApiBase}/api/staff`, ({ request }) => {
        const u = new URL(request.url)
        lastParams = {
          q: u.searchParams.get('q'),
          practiceSlug: u.searchParams.get('practiceSlug'),
          locationSlug: u.searchParams.get('locationSlug'),
        }
        return HttpResponse.json({
          items: [
            {
              userSlug: 'prov1',
              firstName: 'Alex',
              lastName: 'Audiologist',
              practices: [
                { slug: 'acme', name: 'Acme Hearing' },
                { slug: 'beacon', name: 'Beacon Audiology' },
              ],
              locations: [{ slug: 'loc1', name: 'Main Clinic', ownerOrgSlug: 'acme' }],
              activeLicenseCount: 2,
              earliestDueDate: '2026-12-20',
              worstSeverity: 'warning',
            },
          ],
          filterOptions: {
            practices: [
              { slug: 'acme', name: 'Acme Hearing' },
              { slug: 'beacon', name: 'Beacon Audiology' },
            ],
            locations: [
              { slug: 'loc1', name: 'Main Clinic', ownerOrgSlug: 'acme' },
              { slug: 'loc2', name: 'North Clinic', ownerOrgSlug: 'beacon' },
            ],
          },
        })
      }),
    )

    renderWithProviders(<OperationalStaffRoute />, {
      initialEntries: ['/operational/staff'],
      path: '/operational/staff',
    })

    await screen.findByRole('link', { name: 'Alex Audiologist' })

    await user.type(screen.getByPlaceholderText('Search by provider name…'), 'Alex')
    await user.click(screen.getByRole('combobox', { name: 'Filter by practice' }))
    await user.click(screen.getByRole('option', { name: 'Beacon Audiology' }))
    await user.click(screen.getByRole('combobox', { name: 'Filter by location' }))
    await user.click(screen.getByRole('option', { name: 'North Clinic' }))

    await waitFor(() => {
      expect(lastParams).toEqual({
        q: 'Alex',
        practiceSlug: 'beacon',
        locationSlug: 'loc2',
      })
    })
  })

  it('renders empty state when no providers match', async () => {
    server.use(
      http.get(`${testApiBase}/api/staff`, () =>
        HttpResponse.json({
          items: [],
          filterOptions: { practices: [], locations: [] },
        }),
      ),
    )

    renderWithProviders(<OperationalStaffRoute />, {
      initialEntries: ['/operational/staff'],
      path: '/operational/staff',
    })

    expect(await screen.findByText('No providers found')).toBeInTheDocument()
  })

  it('renders error alert when staff list request fails', async () => {
    server.use(
      http.get(`${testApiBase}/api/staff`, () =>
        HttpResponse.json({ title: 'Server error' }, { status: 500 }),
      ),
    )

    renderWithProviders(<OperationalStaffRoute />, {
      initialEntries: ['/operational/staff'],
      path: '/operational/staff',
    })

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Could not load staff list.')
    })
  })
})
