import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4718'
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('assistantGrant', () => {
  it('get parses a disabled grant', async () => {
    server.use(
      http.get(`${baseUrl}/api/me/assistant-grant`, () => HttpResponse.json({ enabled: false })),
    )
    const client = new ApiClient({ baseUrl })
    await expect(client.assistantGrant.get()).resolves.toEqual({ enabled: false })
  })

  it('get parses a connected grant', async () => {
    server.use(
      http.get(`${baseUrl}/api/me/assistant-grant`, () =>
        HttpResponse.json({
          enabled: true,
          status: 'connected',
          slug: 'abc123def456ghi789jkl012',
          connectedAt: '2026-10-07T00:00:00.000Z',
        }),
      ),
    )
    const client = new ApiClient({ baseUrl })
    await expect(client.assistantGrant.get()).resolves.toEqual({
      enabled: true,
      status: 'connected',
      slug: 'abc123def456ghi789jkl012',
      connectedAt: '2026-10-07T00:00:00.000Z',
    })
  })

  it('disconnect posts and accepts an empty body', async () => {
    let method = ''
    server.use(
      http.post(`${baseUrl}/api/me/assistant-grant/disconnect`, ({ request }) => {
        method = request.method
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const client = new ApiClient({ baseUrl })
    await expect(client.assistantGrant.disconnect()).resolves.toBeUndefined()
    expect(method).toBe('POST')
  })
})
