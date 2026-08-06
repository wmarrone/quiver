import { describe, expect, it, beforeAll, afterEach, afterAll } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'
import { ApiError } from '../errors.js'

const baseUrl = 'http://127.0.0.1:4712'

const server = setupServer()

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' })
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('auth', () => {
  it('initiate posts email and returns redirectUrl', async () => {
    server.use(
      http.post(`${baseUrl}/auth/initiate`, async ({ request }) => {
        const body = (await request.json()) as { email: string; next?: string }
        expect(body.email).toBe('a@b.com')
        expect(body.next).toBe('/dash')
        return HttpResponse.json({ redirectUrl: 'https://idp.example/authorize' })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.auth.initiate({ email: 'a@b.com', next: '/dash' })
    expect(r.redirectUrl).toBe('https://idp.example/authorize')
  })

  it('initiate may return signInOptions for cognito_native OTP domains', async () => {
    server.use(
      http.post(`${baseUrl}/auth/initiate`, () =>
        HttpResponse.json({
          redirectUrl: 'https://cognito.example/oauth2/authorize',
          signInOptions: { emailOtp: true, cognitoHosted: true },
        }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.auth.initiate({ email: 'a@acme.com', next: '/' })
    expect(r.signInOptions?.emailOtp).toBe(true)
  })

  it('otpStart and otpVerify round-trip JSON', async () => {
    server.use(
      http.post(`${baseUrl}/auth/otp/start`, () =>
        HttpResponse.json({ otpAttemptId: '550e8400-e29b-41d4-a716-446655440000' }),
      ),
      http.post(`${baseUrl}/auth/otp/verify`, () =>
        HttpResponse.json({ ok: true, next: 'http://localhost:3001/admin' }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const s = await client.auth.otpStart({ email: 'a@b.com' })
    expect(s.otpAttemptId).toContain('550e8400')
    const v = await client.auth.otpVerify({
      otpAttemptId: s.otpAttemptId!,
      email: 'a@b.com',
      code: '123456',
      next: '/admin',
    })
    expect(v.ok).toBe(true)
    expect(v.next).toContain('localhost')
  })

  it('callback uses manual redirect and exposes Location', async () => {
    server.use(
      http.get(`${baseUrl}/auth/callback`, () =>
        HttpResponse.redirect('https://app.example/after', 302),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.auth.callback({ code: 'c', state: 's' })
    expect(r.status).toBe(302)
    expect(r.location).toBe('https://app.example/after')
  })

  it('refresh posts token endpoint', async () => {
    server.use(
      http.post(`${baseUrl}/auth/token/refresh`, () =>
        HttpResponse.json({ expiresIn: 3600, cognitoSub: 'sub-1' }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.auth.refresh()
    expect(r.expiresIn).toBe(3600)
    expect(r.cognitoSub).toBe('sub-1')
  })

  it('logout accepts 204', async () => {
    server.use(http.post(`${baseUrl}/auth/logout`, () => new HttpResponse(null, { status: 204 })))
    const client = new ApiClient({ baseUrl })
    await expect(client.auth.logout()).resolves.toBeUndefined()
  })

  it('session returns principal envelope', async () => {
    server.use(
      http.get(`${baseUrl}/auth/session`, () =>
        HttpResponse.json({
          principal: {
            id: 1,
            slug: 'u1',
            email: 'a@b.com',
            firstName: 'A',
            lastName: 'B',
            orgId: 2,
            orgSlug: 'org-u1',
            orgType: 0,
            isAdmin: true,
            isProvider: false,
            cognitoSub: 'sub',
            canAccessPhi: true,
            homeUserId: 1,
            homeOrgId: 2,
            homeOrgType: 0,
            homeIsAdmin: true,
          },
          impersonation: null,
        }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.auth.session()
    expect(r.principal.id).toBe(1)
    expect(r.principal.slug).toBe('u1')
    expect(r.impersonation).toBeNull()
  })

  it('currentSession returns null on 401', async () => {
    server.use(
      http.get(`${baseUrl}/auth/session`, () =>
        HttpResponse.json({ error: 'unauthenticated' }, { status: 401 }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    await expect(client.auth.currentSession()).resolves.toBeNull()
  })

  it('currentSession sends X-Org-Context when provided', async () => {
    let sawHeader: string | null = null
    server.use(
      http.get(`${baseUrl}/auth/session`, ({ request }) => {
        sawHeader = request.headers.get('X-Org-Context')
        return HttpResponse.json({
          principal: {
            id: 9,
            slug: 'x',
            email: 'x@y.com',
            firstName: 'X',
            lastName: 'Y',
            orgId: 1,
            orgSlug: 'org-x',
            orgType: 2,
            isAdmin: false,
            isProvider: false,
            cognitoSub: null,
            canAccessPhi: false,
            homeUserId: 9,
            homeOrgId: 1,
            homeOrgType: 2,
            homeIsAdmin: false,
          },
          impersonation: null,
        })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.auth.currentSession('stakeholder-org')
    expect(sawHeader).toBe('stakeholder-org')
    expect(r?.principal.canAccessPhi).toBe(false)
  })

  it('currentSession returns session response on 200', async () => {
    server.use(
      http.get(`${baseUrl}/auth/session`, () =>
        HttpResponse.json({
          principal: {
            id: 9,
            slug: 'x',
            email: 'x@y.com',
            firstName: 'X',
            lastName: 'Y',
            orgId: 1,
            orgSlug: 'org-x',
            orgType: 2,
            isAdmin: false,
            isProvider: false,
            cognitoSub: null,
            canAccessPhi: true,
            homeUserId: 9,
            homeOrgId: 1,
            homeOrgType: 2,
            homeIsAdmin: false,
          },
          impersonation: null,
        }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.auth.currentSession()
    expect(r?.principal.id).toBe(9)
    expect(r?.impersonation).toBeNull()
  })

  it('currentSession returns impersonation block when present', async () => {
    server.use(
      http.get(`${baseUrl}/auth/session`, () =>
        HttpResponse.json({
          principal: {
            id: 5,
            slug: 'target',
            email: 't@c.com',
            firstName: 'T',
            lastName: 'G',
            orgId: 7,
            orgSlug: 'org-t',
            orgType: 2,
            isAdmin: false,
            isProvider: false,
            cognitoSub: null,
            canAccessPhi: true,
            homeUserId: 1,
            homeOrgId: 1,
            homeOrgType: 0,
            homeIsAdmin: true,
          },
          impersonation: {
            actorUserId: 1,
            actorEmail: 'op@quiver.com',
            actingAsUserId: 5,
            actingAsEmail: 't@c.com',
          },
        }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.auth.currentSession()
    expect(r?.impersonation?.actorUserId).toBe(1)
    expect(r?.impersonation?.actingAsUserId).toBe(5)
  })

  it('currentSession propagates non-401 errors', async () => {
    server.use(
      http.get(`${baseUrl}/auth/session`, () =>
        HttpResponse.json(
          { type: '/problems/upstream-error', title: 'Upstream', status: 502 },
          { status: 502, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    )
    const client = new ApiClient({ baseUrl })
    await expect(client.auth.currentSession()).rejects.toBeInstanceOf(ApiError)
  })
})
