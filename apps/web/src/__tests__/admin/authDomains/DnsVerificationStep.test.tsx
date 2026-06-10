import { DnsVerificationStep } from '@/components/admin/authDomains/DnsVerificationStep'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { AuthDomainResponse, PostVerifyResponse } from '@quiver/types'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const baseDomain: AuthDomainResponse = {
  id: 1,
  slug: 'pendingone',
  orgId: 1,
  domain: 'acme.example',
  providerType: 'cognito_native',
  providerConfig: {},
  cognitoIdpName: null,
  syncStatus: 'unverified',
  verifiedAt: null,
  verificationRecord: { host: '_quiver-verify.acme.example', value: 'quiver-verify=token' },
  allowJitProvisioning: false,
  emailOtpLoginEnabled: false,
  deactivatedAt: null,
  impersonationOnly: false,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

let verifyCalls = 0

const server = setupServer(
  http.post(`${testApiBase}/api/auth-domains/pendingone/verify`, () => {
    verifyCalls += 1
    const body: PostVerifyResponse = {
      status: 'active',
      authDomain: { ...baseDomain, syncStatus: 'active', verifiedAt: '2025-01-02T00:00:00.000Z' },
    }
    return HttpResponse.json(body)
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  verifyCalls = 0
})
afterAll(() => server.close())

const writeText = vi.fn().mockResolvedValue(undefined)

function installClipboardMock() {
  writeText.mockClear()
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    writable: true,
    value: { writeText },
  })
}

describe('DnsVerificationStep', () => {
  it('renders host and value with copy buttons', () => {
    renderWithProviders(
      <DnsVerificationStep
        authDomain={baseDomain}
        verificationRecord={baseDomain.verificationRecord}
        onVerified={vi.fn()}
      />,
      { path: '/x', initialEntries: ['/x'] },
    )
    expect(screen.getByDisplayValue('_quiver-verify.acme.example')).toBeInTheDocument()
    expect(screen.getByDisplayValue('quiver-verify=token')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy Host' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy Value' })).toBeInTheDocument()
  })

  it('copies value to clipboard when the value copy button is clicked', async () => {
    const user = userEvent.setup()
    installClipboardMock()
    renderWithProviders(
      <DnsVerificationStep
        authDomain={baseDomain}
        verificationRecord={baseDomain.verificationRecord}
        onVerified={vi.fn()}
      />,
      { path: '/x', initialEntries: ['/x'] },
    )
    await user.click(screen.getByRole('button', { name: 'Copy Value' }))
    expect(writeText).toHaveBeenCalledWith('quiver-verify=token')
  })

  it('verify button calls API and emits the updated row', async () => {
    const user = userEvent.setup()
    const onVerified = vi.fn()
    renderWithProviders(
      <DnsVerificationStep
        authDomain={baseDomain}
        verificationRecord={baseDomain.verificationRecord}
        onVerified={onVerified}
      />,
      { path: '/x', initialEntries: ['/x'] },
    )
    await user.click(screen.getByRole('button', { name: /I've added it — verify/i }))
    await waitFor(() => expect(verifyCalls).toBe(1))
    await waitFor(() => expect(onVerified).toHaveBeenCalled())
    const arg = (onVerified.mock.calls[0]?.[0] ?? {}) as AuthDomainResponse
    expect(arg.syncStatus).toBe('active')
  })
})
