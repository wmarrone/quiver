import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { ApiClient } from '../client.js'

const baseUrl = 'http://127.0.0.1:4717'
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const slug = (s: string) => s.padEnd(24, '0')

const session = (over: Record<string, unknown> = {}) => ({
  slug: slug('sess'),
  status: 'active',
  patientSlug: slug('pat'),
  visit: {
    slug: slug('visit'),
    scheduledAt: '2026-03-10T15:00:00.000Z',
    calendarDate: '2026-03-10',
    appointmentTypeKey: null,
  },
  presenter: { slug: slug('user'), displayName: 'Pat Provider' },
  actingAs: null,
  startedAt: '2026-03-10T16:00:00.000Z',
  endedAt: null,
  endReason: null,
  liveScreenKey: null,
  ...over,
})

describe('carePresenter api', () => {
  it('start posts slugs and org context and parses the label', async () => {
    server.use(
      http.post(`${baseUrl}/api/cdr/presenter-sessions`, async ({ request }) => {
        expect(request.headers.get('x-org-context')).toBe('acme')
        expect(await request.json()).toEqual({ patientSlug: slug('pat'), visitSlug: slug('visit') })
        return HttpResponse.json(
          {
            session: session(),
            label: { givenName: 'Test', familyName: 'Patient', dateOfBirth: null },
          },
          { status: 201 },
        )
      }),
    )
    const client = new ApiClient({ baseUrl, defaultTimeoutMs: 0 })
    const r = await client.carePresenter.start(
      { patientSlug: slug('pat'), visitSlug: slug('visit') },
      'acme',
    )
    expect(r.label?.familyName).toBe('Patient')
  })

  it('rejects a response with the wrong shape instead of passing it on', async () => {
    server.use(
      http.get(`${baseUrl}/api/cdr/presenter-sessions/active`, () =>
        HttpResponse.json({ session: { slug: 5 } }),
      ),
    )
    const client = new ApiClient({ baseUrl, defaultTimeoutMs: 0 })
    await expect(client.carePresenter.getActive()).rejects.toMatchObject({ status: 502 })
  })

  it('getActive returns null when there is no open session', async () => {
    server.use(
      http.get(`${baseUrl}/api/cdr/presenter-sessions/active`, () =>
        HttpResponse.json({ session: null }),
      ),
    )
    const client = new ApiClient({ baseUrl, defaultTimeoutMs: 0 })
    expect(await client.carePresenter.getActive()).toBeNull()
  })

  it('end sends the reason and asks fetch to keep the request alive on pagehide', async () => {
    const fetchSpy = vi.fn(
      async () =>
        new Response(JSON.stringify({ session: session({ status: 'ended' }) }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    )
    const client = new ApiClient({ baseUrl, fetch: fetchSpy as never, defaultTimeoutMs: 0 })
    await client.carePresenter.end(slug('sess'), 'logout', 'acme', { keepalive: true })
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`${baseUrl}/api/cdr/presenter-sessions/${slug('sess')}/end`)
    expect(init.keepalive).toBe(true)
    expect(init.credentials).toBe('include')
    expect(new Headers(init.headers).get('x-org-context')).toBe('acme')
    expect(JSON.parse(init.body as string)).toEqual({ reason: 'logout' })
  })

  it('does not set keepalive unless asked', async () => {
    const fetchSpy = vi.fn(
      async () =>
        new Response(JSON.stringify({ session: session() }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    )
    const client = new ApiClient({ baseUrl, fetch: fetchSpy as never, defaultTimeoutMs: 0 })
    await client.carePresenter.heartbeat(slug('sess'))
    const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.keepalive).toBeUndefined()
  })

  it('recordHidden posts kind hidden on the screens route and accepts a null screen', async () => {
    server.use(
      http.post(
        `${baseUrl}/api/cdr/presenter-sessions/${slug('sess')}/screens`,
        async ({ request }) => {
          expect(request.headers.get('x-org-context')).toBe('acme')
          expect(await request.json()).toEqual({ kind: 'hidden' })
          return HttpResponse.json({ screen: null, deduped: false })
        },
      ),
    )
    const client = new ApiClient({ baseUrl, defaultTimeoutMs: 0 })
    const r = await client.carePresenter.recordHidden(slug('sess'), 'acme')
    expect(r).toEqual({ screen: null, deduped: false })
  })

  it('listForPatient passes the visit filter as a query param', async () => {
    server.use(
      http.get(`${baseUrl}/api/cdr/patients/${slug('pat')}/presenter-sessions`, ({ request }) => {
        expect(new URL(request.url).searchParams.get('visit')).toBe(slug('visit'))
        return HttpResponse.json({
          items: [{ session: session({ status: 'ended' }), screens: [] }],
        })
      }),
    )
    const client = new ApiClient({ baseUrl, defaultTimeoutMs: 0 })
    const r = await client.carePresenter.listForPatient(slug('pat'), { visitSlug: slug('visit') })
    expect(r.items).toHaveLength(1)
  })
})
