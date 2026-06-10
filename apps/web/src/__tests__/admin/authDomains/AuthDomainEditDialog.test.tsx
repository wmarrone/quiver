import { AuthDomainEditDialog } from '@/components/admin/authDomains/AuthDomainEditDialog'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { AuthDomainResponse } from '@quiver/types'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const oidcDomain: AuthDomainResponse = {
  id: 1,
  slug: 'oidcdomain',
  orgId: 1,
  domain: 'oidc.example',
  providerType: 'oidc_generic',
  providerConfig: {
    client_id: 'orig-cid',
    oidc_issuer: 'https://idp.example/',
    authorize_scopes: 'openid email',
  },
  cognitoIdpName: 'OidcIdP',
  syncStatus: 'active',
  verifiedAt: '2025-01-02T00:00:00.000Z',
  verificationRecord: null,
  allowJitProvisioning: false,
  emailOtpLoginEnabled: false,
  deactivatedAt: null,
  impersonationOnly: false,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-02T00:00:00.000Z',
}

let patchedBody: Record<string, unknown> | null = null

const server = setupServer(
  http.patch(`${testApiBase}/api/auth-domains/oidcdomain`, async ({ request }) => {
    patchedBody = (await request.json()) as Record<string, unknown>
    return HttpResponse.json(oidcDomain)
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  patchedBody = null
})
afterAll(() => server.close())

describe('AuthDomainEditDialog', () => {
  it('shows "No changes yet" before any edits', async () => {
    renderWithProviders(
      <AuthDomainEditDialog authDomain={oidcDomain} open={true} onOpenChange={vi.fn()} />,
      { path: '/x', initialEntries: ['/x'] },
    )
    await waitFor(() => expect(screen.getByText('Diff preview')).toBeInTheDocument())
    expect(screen.getByText('No changes yet.')).toBeInTheDocument()
  })

  it('reflects changed client id in the diff preview', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <AuthDomainEditDialog authDomain={oidcDomain} open={true} onOpenChange={vi.fn()} />,
      { path: '/x', initialEntries: ['/x'] },
    )
    const clientId = screen.getByLabelText('Client ID') as HTMLInputElement
    await user.clear(clientId)
    await user.type(clientId, 'new-cid')
    await waitFor(() => expect(screen.getByText('orig-cid')).toBeInTheDocument())
    expect(screen.getByText('new-cid')).toBeInTheDocument()
  })

  it('submits PATCH with the updated provider_config', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    renderWithProviders(
      <AuthDomainEditDialog authDomain={oidcDomain} open={true} onOpenChange={onOpenChange} />,
      { path: '/x', initialEntries: ['/x'] },
    )
    const clientId = screen.getByLabelText('Client ID') as HTMLInputElement
    await user.clear(clientId)
    await user.type(clientId, 'new-cid')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(patchedBody).not.toBeNull())
    expect(patchedBody).toEqual({
      allowJitProvisioning: false,
      providerConfig: {
        client_id: 'new-cid',
        oidc_issuer: 'https://idp.example/',
        authorize_scopes: 'openid email',
      },
    })
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })
})
