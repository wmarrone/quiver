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
            orgType: 0,
            isAdmin: true,
            isProvider: false,
            cognitoSub: 'sub',
            canAccessPhi: true,
          },
        }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.auth.session()
    expect(r.principal.id).toBe(1)
    expect(r.principal.slug).toBe('u1')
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

  it('currentSession returns principal on 200', async () => {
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
            orgType: 2,
            isAdmin: false,
            isProvider: false,
            cognitoSub: null,
            canAccessPhi: true,
          },
        }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    const p = await client.auth.currentSession()
    expect(p?.id).toBe(9)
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
