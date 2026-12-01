import OperationalStaffDetailRoute from '@/routes/operational/staff/[slug]'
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
  http.get(`${testApiBase}/api/documents`, ({ request }) => {
    const u = new URL(request.url)
    expect(u.searchParams.get('hostType')).toBe('staff')
    expect(u.searchParams.get('hostSlug')).toBe('prov1')
    return HttpResponse.json([])
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const detailPayload = {
  userSlug: 'prov1',
  firstName: 'Alex',
  lastName: 'Audiologist',
  practices: [{ slug: 'acme', name: 'Acme Hearing' }],
  locations: [{ slug: 'loc1', name: 'Main Clinic', ownerOrgSlug: 'acme' }],
  npiNumber: null,
  licenses: [
    {
      slug: 'lic1',
      userSlug: 'prov1',
      state: 'TX',
      licenseType: 'audiologist',
      licenseTypeUnknown: null,
      licenseNumber: 'TX-AUD-100',
      issuingAuthority: 'TDLR',
      issuedOn: '2024-01-01',
      expiresOn: '2026-12-31',
      renewsOn: null,
      status: 'active',
      notes: null,
      dueDate: '2026-12-31',
      daysUntil: 30,
      severity: 'warning',
      deactivatedAt: null,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    },
  ],
}

describe('OperationalStaffDetailRoute (QVR-152-WEB-04)', () => {
  it('validates NPI client-side, displays duplicate-NPI warning on save, lists licenses, and shows per-org document helper copy', async () => {
    const user = userEvent.setup()
    let patchCalls = 0
    server.use(
      http.get(`${testApiBase}/api/staff/prov1`, () => HttpResponse.json(detailPayload)),
      http.patch(`${testApiBase}/api/staff/prov1/profile`, async ({ request }) => {
        patchCalls++
        const body = (await request.json()) as { npiNumber: string | null }
        expect(body).toEqual({ npiNumber: '1234567893' })
        return HttpResponse.json({
          userSlug: 'prov1',
          npiNumber: '1234567893',
          duplicateNpiWarning: true,
          updatedAt: '2026-12-01T00:00:00.000Z',
        })
      }),
    )

    renderWithProviders(<OperationalStaffDetailRoute />, {
      initialEntries: ['/operational/staff/prov1'],
      path: '/operational/staff/:userSlug',
    })

    expect(await screen.findByRole('heading', { name: 'Alex Audiologist' })).toBeInTheDocument()
    expect(screen.getByText('TX-AUD-100')).toBeInTheDocument()
    expect(
      screen.getByText(/Uploaded license copies are scoped to your organization/i),
    ).toBeInTheDocument()

    // Invalid NPI rejected client-side without calling API (and no echo of bad input!)
    const npiInput = screen.getByLabelText('NPI number')
    await user.type(npiInput, '1234567890')
    await user.click(screen.getByRole('button', { name: 'Save NPI' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('NPI is not valid')
    expect(alert.textContent).not.toContain('1234567890')
    expect(patchCalls).toBe(0)

    // Valid CMS NPI saves and surfaces duplicateNpiWarning banner
    await user.clear(npiInput)
    await user.type(npiInput, '1234567893')
    await user.click(screen.getByRole('button', { name: 'Save NPI' }))

    await waitFor(() => {
      expect(patchCalls).toBe(1)
    })
    expect(
      await screen.findByText(/Another active provider in your scope shares this NPI/i),
    ).toBeInTheDocument()
  })
})
