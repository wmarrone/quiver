import { describe, expect, it, beforeAll, afterEach, afterAll } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'
import type { ApiError } from '../errors.js'

const baseUrl = 'http://127.0.0.1:4711'

const server = setupServer()

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' })
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('ApiClient.request', () => {
  it('sends credentials include and default headers', async () => {
    server.use(
      http.get(`${baseUrl}/api/orgs`, ({ request }) => {
        expect(request.credentials).toBe('include')
        expect(request.headers.get('X-Custom')).toBe('yes')
        return HttpResponse.json([])
      }),
    )
    const client = new ApiClient({
      baseUrl,
      defaultHeaders: { 'X-Custom': 'yes' },
    })
    await client.request('GET', '/api/orgs')
  })

  it('serializes query string and JSON body', async () => {
    server.use(
      http.get(`${baseUrl}/api/orgs`, ({ request }) => {
        const u = new URL(request.url)
        expect(u.searchParams.get('includeDeactivated')).toBe('true')
        expect(u.searchParams.get('type')).toBe('3')
        return HttpResponse.json([])
      }),
    )
    const client = new ApiClient({ baseUrl })
    await client.request('GET', '/api/orgs', {
      query: { includeDeactivated: true, type: 3 },
    })
  })

  it('sets X-Org-Context when provided', async () => {
    server.use(
      http.get(`${baseUrl}/api/users`, ({ request }) => {
        expect(request.headers.get('X-Org-Context')).toBe('other-org')
        return HttpResponse.json([])
      }),
    )
    const client = new ApiClient({ baseUrl })
    await client.request('GET', '/api/users', { xOrgContext: 'other-org' })
  })

  it('parses application/problem+json into ApiError', async () => {
    server.use(
      http.post(`${baseUrl}/api/orgs`, () =>
        HttpResponse.json(
          {
            type: '/problems/bad-request',
            title: 'Invalid request',
            status: 422,
            detail: 'slug is required',
            code: 'presenter_session_not_found',
          },
          { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    )
    const client = new ApiClient({ baseUrl })
    await expect(client.request('POST', '/api/orgs', { body: {} })).rejects.toMatchObject({
      name: 'ApiError',
      status: 422,
      type: '/problems/bad-request',
      title: 'Invalid request',
      detail: 'slug is required',
      code: 'presenter_session_not_found',
    } as Partial<ApiError>)
  })

  it('wraps non-problem error bodies in ApiError', async () => {
    server.use(
      http.post(`${baseUrl}/auth/token/refresh`, () =>
        HttpResponse.json({ error: 'no_refresh_token' }, { status: 401 }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    await expect(client.request('POST', '/auth/token/refresh', {})).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      detail: 'no_refresh_token',
    })
  })

  it('returns raw body when parseJson is false on 2xx', async () => {
    server.use(http.get(`${baseUrl}/probe`, () => new HttpResponse('plain', { status: 200 })))
    const client = new ApiClient({ baseUrl })
    const r = await client.request('GET', '/probe', { parseJson: false })
    expect(r.status).toBe(200)
    expect(r.bodyText).toBe('plain')
  })

  it('aborts via defaultTimeoutMs', async () => {
    server.use(
      http.get(`${baseUrl}/slow`, async () => {
        await new Promise((r) => setTimeout(r, 200))
        return HttpResponse.json({ ok: true })
      }),
    )
    const client = new ApiClient({ baseUrl, defaultTimeoutMs: 20 })
    await expect(client.request('GET', '/slow')).rejects.toSatisfy(
      (e: unknown) => e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError'),
    )
  })

  it('disables default timeout when defaultTimeoutMs is 0', async () => {
    server.use(http.get(`${baseUrl}/api/orgs`, () => HttpResponse.json([])))
    const client = new ApiClient({ baseUrl, defaultTimeoutMs: 0 })
    await expect(client.request('GET', '/api/orgs')).resolves.toEqual([])
  })
})
