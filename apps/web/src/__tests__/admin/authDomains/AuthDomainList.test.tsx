import { AuthDomainList } from '@/components/admin/authDomains/AuthDomainList'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { AuthDomainResponse, OrgResponse } from '@quiver/types'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const orgs: OrgResponse[] = [
  {
    id: 1,
    slug: 'alpha',
    name: 'Alpha Clinic',
    type: 2,
    isHipaaCe: false,
    ehrSystem: null,
    ehrPracticeId: null,
    isPracticeGroup: false,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 2,
    slug: 'beta',
    name: 'Beta Network',
    type: 1,
    isHipaaCe: false,
    ehrSystem: null,
    ehrPracticeId: null,
    isPracticeGroup: false,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
]

const alphaDomain: AuthDomainResponse = {
  id: 11,
  slug: 'alphaco',
  orgId: 1,
  domain: 'alpha.example',
  providerType: 'oidc_generic',
  providerConfig: { client_id: 'cid' },
  cognitoIdpName: 'AlphaIdP',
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

const betaDomain: AuthDomainResponse = {
  id: 12,
  slug: 'betaco',
  orgId: 2,
  domain: 'beta.example',
  providerType: 'saml_generic',
  providerConfig: { metadata_url: 'https://idp.beta.example/metadata' },
  cognitoIdpName: null,
  syncStatus: 'unverified',
  verifiedAt: null,
  verificationRecord: { host: '_quiver-verify.beta.example', value: 'quiver-verify=abc' },
  allowJitProvisioning: false,
  emailOtpLoginEnabled: false,
  deactivatedAt: null,
  impersonationOnly: false,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const requests: Array<{ url: string }> = []

const server = setupServer(
  http.get(`${testApiBase}/api/orgs`, () => HttpResponse.json(orgs)),
  http.get(`${testApiBase}/api/orgs/alpha`, () => HttpResponse.json(orgs[0])),
  http.get(`${testApiBase}/api/orgs/beta`, () => HttpResponse.json(orgs[1])),
  http.get(`${testApiBase}/api/orgs/:slug/auth-domains`, ({ params, request }) => {
    requests.push({ url: request.url })
    if (params.slug === 'alpha') return HttpResponse.json([alphaDomain])
    if (params.slug === 'beta') return HttpResponse.json([betaDomain])
    return HttpResponse.json([])
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  requests.length = 0
})
afterAll(() => server.close())

describe('AuthDomainList', () => {
  it('aggregates auth domains across all orgs by default', async () => {
    renderWithProviders(<AuthDomainList onCreateClick={vi.fn()} />, {
      path: '/admin/auth-domains',
      initialEntries: ['/admin/auth-domains'],
    })
    await waitFor(() => expect(screen.getByText('alpha.example')).toBeInTheDocument())
    expect(screen.getByText('beta.example')).toBeInTheDocument()
    const orgCalls = requests.filter((r) => r.url.includes('/auth-domains'))
    expect(orgCalls.length).toBe(2)
  })

  it('only fetches the chosen org when filter is set', async () => {
    const user = userEvent.setup()
    renderWithProviders(<AuthDomainList onCreateClick={vi.fn()} />, {
      path: '/admin/auth-domains',
      initialEntries: ['/admin/auth-domains'],
    })
    await waitFor(() => expect(screen.getByText('alpha.example')).toBeInTheDocument())
    requests.length = 0
    const trigger = screen.getByRole('combobox', { name: 'Filter by organization' })
    await user.click(trigger)
    await user.click(screen.getByRole('option', { name: 'Alpha Clinic' }))
    await waitFor(() => {
      const orgCalls = requests.filter((r) => r.url.includes('/orgs/alpha/auth-domains'))
      expect(orgCalls.length).toBeGreaterThan(0)
    })
    await waitFor(() => expect(screen.queryByText('beta.example')).not.toBeInTheDocument())
  })

  it('filters by sync status client-side', async () => {
    const user = userEvent.setup()
    renderWithProviders(<AuthDomainList onCreateClick={vi.fn()} />, {
      path: '/admin/auth-domains',
      initialEntries: ['/admin/auth-domains'],
    })
    await waitFor(() => expect(screen.getByText('alpha.example')).toBeInTheDocument())
    const trigger = screen.getByRole('combobox', { name: 'Filter by sync status' })
    await user.click(trigger)
    await user.click(screen.getByRole('option', { name: 'unverified' }))
    await waitFor(() => expect(screen.queryByText('alpha.example')).not.toBeInTheDocument())
    expect(screen.getByText('beta.example')).toBeInTheDocument()
  })
})
