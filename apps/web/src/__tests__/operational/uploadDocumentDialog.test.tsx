import { UploadDocumentDialog } from '@/components/operational/UploadDocumentDialog'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen } from '@testing-library/react'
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
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-licenses`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      self: { id: 10, slug: 'acme', name: 'Acme Hearing', type: 2 },
      practices: [],
      canOwnNetworkScope: false,
      operationalScopeOrgCount: 1,
    }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('UploadDocumentDialog (QVR-152-WEB-05)', () => {
  it('omits staff from the org-wide document host-type picker', async () => {
    const user = userEvent.setup()

    renderWithProviders(<UploadDocumentDialog open={true} onOpenChange={() => undefined} />, {
      initialEntries: ['/operational/documents'],
      path: '/operational/documents',
    })

    const trigger = await screen.findByRole('combobox', { name: /Associated with/i })
    await user.click(trigger)

    const options = await screen.findAllByRole('option')
    const labels = options.map((o) => o.textContent?.trim() ?? '')
    expect(labels.length).toBeGreaterThan(0)
    expect(labels.some((l) => /^staff$/i.test(l))).toBe(false)
  })
})
