import { describe, expect, it, beforeAll, afterEach, afterAll } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4715'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const ad = {
  id: 1,
  slug: 'ad-slug',
  orgId: 2,
  domain: 'example.com',
  providerType: 'cognito_native',
  providerConfig: {},
  cognitoIdpName: null,
  syncStatus: 'unverified',
  verifiedAt: null,
  verificationRecord: { host: '_quiver-verify.example.com', value: 'tok' },
  allowJitProvisioning: false,
  emailOtpLoginEnabled: false,
  deactivatedAt: null,
  impersonationOnly: false,
  createdAt: '2020-01-01T00:00:00.000Z',
  updatedAt: '2020-01-01T00:00:00.000Z',
}

describe('authDomains', () => {
  it('listByOrg', async () => {
    server.use(http.get(`${baseUrl}/api/orgs/acme/auth-domains`, () => HttpResponse.json([ad])))
    const client = new ApiClient({ baseUrl })
    const rows = await client.authDomains.listByOrg('acme')
    expect(rows[0]?.slug).toBe('ad-slug')
  })

  it('createForOrg', async () => {
    server.use(
      http.post(`${baseUrl}/api/orgs/acme/auth-domains`, async ({ request }) => {
        const body = (await request.json()) as { domain: string }
        expect(body.domain).toBe('mail.example.com')
        return HttpResponse.json({ ...ad, domain: 'mail.example.com' }, { status: 201 })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.authDomains.createForOrg('acme', {
      domain: 'mail.example.com',
      providerType: 'cognito_native',
      providerConfig: {},
    })
    expect(r.domain).toBe('mail.example.com')
  })

  it('get', async () => {
    server.use(http.get(`${baseUrl}/api/auth-domains/ad-slug`, () => HttpResponse.json(ad)))
    const client = new ApiClient({ baseUrl })
    const r = await client.authDomains.get('ad-slug')
    expect(r.slug).toBe('ad-slug')
  })

  it('patch', async () => {
    server.use(
      http.patch(`${baseUrl}/api/auth-domains/ad-slug`, async ({ request }) => {
        const body = (await request.json()) as { providerConfig: Record<string, unknown> }
        expect(body.providerConfig.a).toBe(1)
        return HttpResponse.json({ ...ad, providerConfig: body.providerConfig })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.authDomains.patch('ad-slug', { providerConfig: { a: 1 } })
    expect(r.providerConfig).toEqual({ a: 1 })
  })

  it('delete', async () => {
    server.use(
      http.delete(
        `${baseUrl}/api/auth-domains/ad-slug`,
        () => new HttpResponse(null, { status: 204 }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    await expect(client.authDomains.delete('ad-slug')).resolves.toBeUndefined()
  })

  it('listUsers', async () => {
    server.use(
      http.get(`${baseUrl}/api/auth-domains/ad-slug/users`, ({ request }) => {
        const u = new URL(request.url)
        expect(u.searchParams.get('includeDeactivated')).toBe('true')
        return HttpResponse.json({
          users: [
            {
              slug: 'usr',
              email: 'a@example.com',
              firstName: 'Pending',
              lastName: 'User',
              provisioningStatus: 'invited',
              deactivatedAt: null,
              homeOrgSlug: 'acme',
              homeOrgName: 'Acme',
              homeOrgAffiliated: true,
              memberships: [{ orgSlug: 'acme', orgName: 'Acme' }],
            },
          ],
        })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.authDomains.listUsers('ad-slug', { includeDeactivated: true })
    expect(r.users[0]?.slug).toBe('usr')
    expect(r.users[0]?.homeOrgAffiliated).toBe(true)
  })

  it('verify', async () => {
    server.use(
      http.post(`${baseUrl}/api/auth-domains/ad-slug/verify`, () =>
        HttpResponse.json({ status: 'active' as const, authDomain: ad }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.authDomains.verify('ad-slug')
    expect(r.status).toBe('active')
  })

  it('reconcile', async () => {
    server.use(
      http.post(`${baseUrl}/api/internal/auth-domains/reconcile`, () =>
        HttpResponse.json({ drift: [] }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.authDomains.reconcile()
    expect(r.drift).toEqual([])
  })

  it('getSetupHints', async () => {
    server.use(
      http.get(`${baseUrl}/api/internal/auth-domains/setup-hints`, () =>
        HttpResponse.json({
          cognitoIdpRedirectUri: 'https://pool.auth.us-east-2.amazoncognito.com/oauth2/idpresponse',
        }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.authDomains.getSetupHints()
    expect(r.cognitoIdpRedirectUri).toContain('/oauth2/idpresponse')
  })
})
