import { AuthDomainDeleteDialog } from '@/components/admin/authDomains/AuthDomainDeleteDialog'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { AuthDomainResponse } from '@quiver/types'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const domain: AuthDomainResponse = {
  id: 1,
  slug: 'gone',
  orgId: 1,
  domain: 'leave.example',
  providerType: 'oidc_generic',
  providerConfig: { client_id: 'cid' },
  cognitoIdpName: null,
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

let deleteCalls = 0

const server = setupServer(
  http.delete(`${testApiBase}/api/auth-domains/gone`, () => {
    deleteCalls += 1
    return new HttpResponse(null, { status: 204 })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  deleteCalls = 0
})
afterAll(() => server.close())

describe('AuthDomainDeleteDialog', () => {
  it('surfaces the Cognito-side consequence copy', () => {
    renderWithProviders(
      <AuthDomainDeleteDialog authDomain={domain} open={true} onOpenChange={vi.fn()} />,
      { path: '/x', initialEntries: ['/x'] },
    )
    expect(screen.getByText(/deprovision the Cognito identity provider/i)).toBeInTheDocument()
    expect(screen.getByText(/Existing sessions remain valid/i)).toBeInTheDocument()
  })

  it('cancel does not call DELETE', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    renderWithProviders(
      <AuthDomainDeleteDialog authDomain={domain} open={true} onOpenChange={onOpenChange} />,
      { path: '/x', initialEntries: ['/x'] },
    )
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(deleteCalls).toBe(0)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('confirm calls DELETE and notifies parent', async () => {
    const user = userEvent.setup()
    const onDeleted = vi.fn()
    renderWithProviders(
      <AuthDomainDeleteDialog
        authDomain={domain}
        open={true}
        onOpenChange={vi.fn()}
        onDeleted={onDeleted}
      />,
      { path: '/x', initialEntries: ['/x'] },
    )
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(deleteCalls).toBe(1))
    await waitFor(() => expect(onDeleted).toHaveBeenCalled())
  })
})
