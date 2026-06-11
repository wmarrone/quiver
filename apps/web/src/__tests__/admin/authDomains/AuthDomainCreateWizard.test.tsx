import { AuthDomainCreateWizard } from '@/components/admin/authDomains/AuthDomainCreateWizard'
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
]

let postedBody: Record<string, unknown> | null = null

function makeResponse(domain: string): AuthDomainResponse {
  return {
    id: 1,
    slug: 'createdslug',
    orgId: 1,
    domain,
    providerType: 'cognito_native',
    providerConfig: {},
    cognitoIdpName: null,
    syncStatus: 'unverified',
    verifiedAt: null,
    verificationRecord: { host: `_quiver-verify.${domain}`, value: 'quiver-verify=abc' },
    allowJitProvisioning: false,
    emailOtpLoginEnabled: false,
    deactivatedAt: null,
    impersonationOnly: false,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  }
}

const SETUP_HINTS = {
  cognitoIdpRedirectUri: 'https://pool.auth.us-east-2.amazoncognito.com/oauth2/idpresponse',
}

const server = setupServer(
  http.get(`${testApiBase}/api/orgs`, () => HttpResponse.json(orgs)),
  http.get(`${testApiBase}/api/internal/auth-domains/setup-hints`, () =>
    HttpResponse.json(SETUP_HINTS),
  ),
  http.post(`${testApiBase}/api/orgs/:slug/auth-domains`, async ({ request }) => {
    postedBody = (await request.json()) as Record<string, unknown>
    const domain = typeof postedBody.domain === 'string' ? postedBody.domain : 'placeholder.example'
    return HttpResponse.json(makeResponse(domain), { status: 201 })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  postedBody = null
})
afterAll(() => server.close())

async function pickOrg(user: ReturnType<typeof userEvent.setup>) {
  const orgTrigger = screen.getByRole('combobox', { name: 'Organization' })
  await user.click(orgTrigger)
  await user.click(screen.getByRole('option', { name: 'Alpha Clinic' }))
}

async function pickProvider(user: ReturnType<typeof userEvent.setup>, optionLabel: string) {
  const providerTrigger = screen.getByRole('combobox', { name: 'Provider type' })
  await user.click(providerTrigger)
  await user.click(screen.getByRole('option', { name: optionLabel }))
}

describe('AuthDomainCreateWizard', () => {
  it('submits cognito_native body with empty providerConfig', async () => {
    const user = userEvent.setup()
    const onComplete = vi.fn()
    renderWithProviders(<AuthDomainCreateWizard onCancel={vi.fn()} onComplete={onComplete} />, {
      path: '/admin/auth-domains/new',
      initialEntries: ['/admin/auth-domains/new'],
    })
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Organization' })).toBeInTheDocument(),
    )
    await pickOrg(user)
    await user.type(screen.getByLabelText('Email domain'), 'acme.example')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() =>
      expect(screen.getByText(/Cognito-native providers use the user pool/i)).toBeInTheDocument(),
    )
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(postedBody).not.toBeNull())
    expect(postedBody).toMatchObject({
      domain: 'acme.example',
      providerType: 'cognito_native',
      providerConfig: {},
    })
  })

  it('submits OIDC body with snake_case provider config', async () => {
    const user = userEvent.setup()
    renderWithProviders(<AuthDomainCreateWizard onCancel={vi.fn()} onComplete={vi.fn()} />, {
      path: '/admin/auth-domains/new',
      initialEntries: ['/admin/auth-domains/new'],
    })
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Organization' })).toBeInTheDocument(),
    )
    await pickOrg(user)
    await user.type(screen.getByLabelText('Email domain'), 'acme.example')
    await pickProvider(user, 'OIDC (generic)')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.type(screen.getByLabelText('Client ID'), 'oidc-cid')
    await user.type(screen.getByLabelText(/^Client secret/i), 'oidc-csec')
    await user.type(screen.getByLabelText(/OIDC issuer/i), 'https://idp.example/')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(postedBody).not.toBeNull())
    expect(postedBody).toMatchObject({
      domain: 'acme.example',
      providerType: 'oidc_generic',
      providerConfig: {
        client_id: 'oidc-cid',
        client_secret: 'oidc-csec',
        oidc_issuer: 'https://idp.example/',
        authorize_scopes: 'openid email profile',
      },
    })
  })

  it('shows Entra setup guide and submits default scopes', async () => {
    const user = userEvent.setup()
    renderWithProviders(<AuthDomainCreateWizard onCancel={vi.fn()} onComplete={vi.fn()} />, {
      path: '/admin/auth-domains/new',
      initialEntries: ['/admin/auth-domains/new'],
    })
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Organization' })).toBeInTheDocument(),
    )
    await pickOrg(user)
    await user.type(screen.getByLabelText('Email domain'), 'acme.example')
    await pickProvider(user, 'Microsoft Entra')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(screen.getByText('Microsoft Entra setup')).toBeInTheDocument())
    expect(screen.getByDisplayValue(SETUP_HINTS.cognitoIdpRedirectUri)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Client ID'), 'entra-cid')
    await user.type(screen.getByLabelText(/^Client secret/i), 'entra-csec')
    await user.type(
      screen.getByLabelText(/OIDC issuer/i),
      'https://login.microsoftonline.com/11111111-1111-1111-1111-111111111111/v2.0',
    )
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(postedBody).not.toBeNull())
    expect(postedBody).toMatchObject({
      domain: 'acme.example',
      providerType: 'microsoft_entra',
      providerConfig: {
        client_id: 'entra-cid',
        client_secret: 'entra-csec',
        oidc_issuer: 'https://login.microsoftonline.com/11111111-1111-1111-1111-111111111111/v2.0',
        authorize_scopes: 'openid email profile',
      },
    })
  })

  it('blocks Entra create when issuer is missing /v2.0', async () => {
    const user = userEvent.setup()
    renderWithProviders(<AuthDomainCreateWizard onCancel={vi.fn()} onComplete={vi.fn()} />, {
      path: '/admin/auth-domains/new',
      initialEntries: ['/admin/auth-domains/new'],
    })
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Organization' })).toBeInTheDocument(),
    )
    await pickOrg(user)
    await user.type(screen.getByLabelText('Email domain'), 'acme.example')
    await pickProvider(user, 'Microsoft Entra')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.type(screen.getByLabelText('Client ID'), 'entra-cid')
    await user.type(screen.getByLabelText(/^Client secret/i), 'entra-csec')
    await user.type(
      screen.getByLabelText(/OIDC issuer/i),
      'https://login.microsoftonline.com/11111111-1111-1111-1111-111111111111',
    )
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(screen.getByText(/Must end with \/v2\.0/i)).toBeInTheDocument())
    expect(postedBody).toBeNull()
  })

  it('submits SAML body with metadata_url', async () => {
    const user = userEvent.setup()
    renderWithProviders(<AuthDomainCreateWizard onCancel={vi.fn()} onComplete={vi.fn()} />, {
      path: '/admin/auth-domains/new',
      initialEntries: ['/admin/auth-domains/new'],
    })
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Organization' })).toBeInTheDocument(),
    )
    await pickOrg(user)
    await user.type(screen.getByLabelText('Email domain'), 'acme.example')
    await pickProvider(user, 'SAML (generic)')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.type(screen.getByLabelText('Metadata URL'), 'https://idp.example/metadata.xml')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(postedBody).not.toBeNull())
    expect(postedBody).toMatchObject({
      domain: 'acme.example',
      providerType: 'saml_generic',
      providerConfig: {
        metadata_url: 'https://idp.example/metadata.xml',
      },
    })
  })

  it('shows DNS verification step after create', async () => {
    const user = userEvent.setup()
    const onComplete = vi.fn()
    renderWithProviders(<AuthDomainCreateWizard onCancel={vi.fn()} onComplete={onComplete} />, {
      path: '/admin/auth-domains/new',
      initialEntries: ['/admin/auth-domains/new'],
    })
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Organization' })).toBeInTheDocument(),
    )
    await pickOrg(user)
    await user.type(screen.getByLabelText('Email domain'), 'acme.example')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(screen.getByText('Add this DNS TXT record')).toBeInTheDocument())
    expect(screen.getByDisplayValue('_quiver-verify.acme.example')).toBeInTheDocument()
    expect(screen.getByDisplayValue('quiver-verify=abc')).toBeInTheDocument()
  })
})
