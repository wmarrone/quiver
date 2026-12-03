import OperationalStaffDetailRoute from '@/routes/operational/staff/[slug]'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen, waitFor, within } from '@testing-library/react'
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

const activeLicense = {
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
}

const deactivatedLicense = {
  ...activeLicense,
  slug: 'lic-old',
  state: 'OK',
  licenseNumber: 'OK-AUD-OLD',
  deactivatedAt: '2025-06-01T00:00:00.000Z',
}

const detailPayload = {
  userSlug: 'prov1',
  firstName: 'Alex',
  lastName: 'Audiologist',
  practices: [
    { slug: 'acme', name: 'Acme Hearing' },
    { slug: 'beacon', name: 'Beacon Audiology' },
  ],
  locations: [{ slug: 'loc1', name: 'Main Clinic', ownerOrgSlug: 'acme' }],
  npiNumber: null as string | null,
  licenses: [activeLicense],
}

describe('OperationalStaffDetailRoute (QVR-152-WEB-04)', () => {
  it('validates NPI client-side, displays duplicate-NPI warning on save, renders multi-practice badges and License copies scoping note', async () => {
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
    expect(screen.getByText('Acme Hearing')).toBeInTheDocument()
    expect(screen.getByText('Beacon Audiology')).toBeInTheDocument()
    expect(screen.getByText(/Shared across practices where they practice/i)).toBeInTheDocument()
    expect(screen.getByText('TX-AUD-100')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'License copies' })).toBeInTheDocument()
    expect(
      screen.getByText(/Uploaded license copies are scoped to your organizations in scope/i),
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

  it('clears an existing NPI when Clear is clicked', async () => {
    const user = userEvent.setup()
    let clearedBody: unknown = null
    server.use(
      http.get(`${testApiBase}/api/staff/prov1`, () =>
        HttpResponse.json({ ...detailPayload, npiNumber: '1234567893' }),
      ),
      http.patch(`${testApiBase}/api/staff/prov1/profile`, async ({ request }) => {
        clearedBody = await request.json()
        return HttpResponse.json({
          userSlug: 'prov1',
          npiNumber: null,
          duplicateNpiWarning: false,
          updatedAt: '2026-12-01T00:00:00.000Z',
        })
      }),
    )

    renderWithProviders(<OperationalStaffDetailRoute />, {
      initialEntries: ['/operational/staff/prov1'],
      path: '/operational/staff/:userSlug',
    })

    const clearBtn = await screen.findByRole('button', { name: 'Clear' })
    expect(screen.getByLabelText('NPI number')).toHaveValue('1234567893')
    await user.click(clearBtn)

    await waitFor(() => {
      expect(clearedBody).toEqual({ npiNumber: null })
    })
  })

  it('toggles Show deactivated to include deactivated licenses in the table', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/staff/prov1`, ({ request }) => {
        const includeDeactivated =
          new URL(request.url).searchParams.get('includeDeactivated') === 'true'
        return HttpResponse.json({
          ...detailPayload,
          licenses: includeDeactivated ? [activeLicense, deactivatedLicense] : [activeLicense],
        })
      }),
    )

    renderWithProviders(<OperationalStaffDetailRoute />, {
      initialEntries: ['/operational/staff/prov1'],
      path: '/operational/staff/:userSlug',
    })

    expect(await screen.findByText('TX-AUD-100')).toBeInTheDocument()
    expect(screen.queryByText('OK-AUD-OLD')).not.toBeInTheDocument()

    await user.click(screen.getByRole('switch', { name: 'Show deactivated' }))

    expect(await screen.findByText('OK-AUD-OLD')).toBeInTheDocument()
    expect(screen.getByText('Deactivated')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit OK license' })).not.toBeInTheDocument()
  })

  it('opens Add license dialog, submits a new license, and surfaces 409 conflict inline', async () => {
    const user = userEvent.setup()
    let postedBody: unknown = null
    let shouldConflict = true

    server.use(
      http.get(`${testApiBase}/api/staff/prov1`, () => HttpResponse.json(detailPayload)),
      http.post(`${testApiBase}/api/staff/prov1/licenses`, async ({ request }) => {
        postedBody = await request.json()
        if (shouldConflict) {
          return HttpResponse.json(
            {
              title: 'License already exists',
              detail:
                'An active license already exists for this provider, state, and license type.',
            },
            { status: 409 },
          )
        }
        return HttpResponse.json(
          {
            ...activeLicense,
            slug: 'lic-new',
            state: 'CO',
            licenseNumber: 'CO-AUD-555',
          },
          { status: 201 },
        )
      }),
    )

    renderWithProviders(<OperationalStaffDetailRoute />, {
      initialEntries: ['/operational/staff/prov1'],
      path: '/operational/staff/:userSlug',
    })

    await screen.findByRole('heading', { name: 'Alex Audiologist' })
    await user.click(screen.getByRole('button', { name: /Add license/i }))

    const dialog = await screen.findByRole('dialog', { name: 'Add state license' })
    await user.click(within(dialog).getByRole('combobox', { name: 'State' }))
    await user.click(screen.getByRole('option', { name: 'CO — Colorado' }))

    const inputs = within(dialog).getAllByRole('textbox')
    // First textbox is License number
    await user.type(inputs[0]!, 'CO-AUD-555')
    await user.click(within(dialog).getByRole('button', { name: 'Add license' }))

    expect(
      await within(dialog).findByText(
        /An active license already exists for this provider, state, and license type/i,
      ),
    ).toBeInTheDocument()
    expect(postedBody).toMatchObject({
      state: 'CO',
      licenseType: 'audiologist',
      licenseNumber: 'CO-AUD-555',
      status: 'active',
    })

    // Retry when API succeeds -> dialog closes
    shouldConflict = false
    await user.click(within(dialog).getByRole('button', { name: 'Add license' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Add state license' })).not.toBeInTheDocument()
    })
  })

  it('opens Edit license dialog and submits PATCH updates', async () => {
    const user = userEvent.setup()
    let patchedBody: unknown = null

    server.use(
      http.get(`${testApiBase}/api/staff/prov1`, () => HttpResponse.json(detailPayload)),
      http.patch(`${testApiBase}/api/staff/prov1/licenses/lic1`, async ({ request }) => {
        patchedBody = await request.json()
        return HttpResponse.json({
          ...activeLicense,
          licenseNumber: 'TX-AUD-200',
          notes: 'Renewed online',
        })
      }),
    )

    renderWithProviders(<OperationalStaffDetailRoute />, {
      initialEntries: ['/operational/staff/prov1'],
      path: '/operational/staff/:userSlug',
    })

    await screen.findByText('TX-AUD-100')
    await user.click(screen.getByRole('button', { name: 'Edit TX license' }))

    const dialog = await screen.findByRole('dialog', { name: 'Edit state license' })
    const textboxes = within(dialog).getAllByRole('textbox')
    await user.clear(textboxes[0]!)
    await user.type(textboxes[0]!, 'TX-AUD-200')
    await user.type(textboxes[2]!, 'Renewed online')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    await waitFor(() => {
      expect(patchedBody).toMatchObject({
        state: 'TX',
        licenseNumber: 'TX-AUD-200',
        notes: 'Renewed online',
      })
    })
  })

  it('opens Deactivate confirmation dialog and calls DELETE on confirm', async () => {
    const user = userEvent.setup()
    let deleteCalled = false

    server.use(
      http.get(`${testApiBase}/api/staff/prov1`, () => HttpResponse.json(detailPayload)),
      http.delete(`${testApiBase}/api/staff/prov1/licenses/lic1`, () => {
        deleteCalled = true
        return new HttpResponse(null, { status: 204 })
      }),
    )

    renderWithProviders(<OperationalStaffDetailRoute />, {
      initialEntries: ['/operational/staff/prov1'],
      path: '/operational/staff/:userSlug',
    })

    await screen.findByText('TX-AUD-100')
    await user.click(screen.getByRole('button', { name: 'Deactivate TX license' }))

    const alertDialog = await screen.findByRole('alertdialog')
    expect(
      within(alertDialog).getByText(/Deactivate TX license \(TX-AUD-100\)/i),
    ).toBeInTheDocument()
    await user.click(within(alertDialog).getByRole('button', { name: 'Deactivate license' }))

    await waitFor(() => {
      expect(deleteCalled).toBe(true)
    })
  })
})
