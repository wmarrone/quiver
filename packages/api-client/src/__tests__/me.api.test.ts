import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4717'
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('me impersonation', () => {
  it('listImpersonationCandidates passes orgSlug and q', async () => {
    server.use(
      http.get(`${baseUrl}/api/me/impersonate/candidates`, ({ request }) => {
        const u = new URL(request.url)
        expect(u.searchParams.get('orgSlug')).toBe('acme')
        expect(u.searchParams.get('q')).toBe('jane')
        return HttpResponse.json({
          users: [
            {
              id: 9,
              email: 'jane@acme.com',
              firstName: 'Jane',
              lastName: 'Doe',
              isAdmin: false,
              isProvider: true,
            },
          ],
        })
      }),
    )
    const client = new ApiClient({ baseUrl })
    const r = await client.me.listImpersonationCandidates({ orgSlug: 'acme', q: 'jane' })
    expect(r.users).toHaveLength(1)
    expect(r.users[0]?.email).toBe('jane@acme.com')
  })

  it('stopImpersonation deletes impersonation', async () => {
    server.use(
      http.delete(`${baseUrl}/api/me/impersonate`, () => new HttpResponse(null, { status: 204 })),
    )
    const client = new ApiClient({ baseUrl })
    await expect(client.me.stopImpersonation()).resolves.toBeUndefined()
  })
})
