import { afterEach, describe, expect, it, vi } from 'vitest'
import { NoahEsApiClient, NoahEsUpstreamError } from '../../services/noahEs/NoahEsApiClient'

const TENANT = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const SUBSCRIPTION = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const BASE = 'https://api.example.test'
const COLLECTION = `${BASE}/${TENANT}/api/EventSubscriptions`
const body = { name: 'quiver-conn', eventSubscriptions: [] }

type Call = { url: string; method: string; headers: Record<string, string>; body: string | null }

function client(): NoahEsApiClient {
  return new NoahEsApiClient({
    secrets: {
      getJson: async () => ({ target: 'qa', clientId: 'cid', clientSecret: 'sec' }),
    } as never,
    envName: 'test',
    target: 'qa',
    tokenUrl: 'https://idp.example.test/connect/token',
    tokenHosts: ['idp.example.test'],
  })
}

function stubHimsa(respond: (call: Call) => Response): Call[] {
  const calls: Call[] = []
  vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
    if (String(url).endsWith('/connect/token')) {
      return Response.json({ access_token: 'tok', expires_in: 3600 })
    }
    const call: Call = {
      url: String(url),
      method: init?.method ?? 'GET',
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === 'string' ? init.body : null,
    }
    calls.push(call)
    return respond(call)
  })
  return calls
}

describe('NOAH ES event subscription client (QA swagger contract)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('creates with POST, an idempotency key, and reads eventSubscriptionId', async () => {
    const calls = stubHimsa(() => Response.json({ eventSubscriptionId: SUBSCRIPTION }))
    const result = await client().upsertEventSubscription({
      apiBaseUrl: BASE,
      tenantId: TENANT,
      subscriptionId: null,
      name: 'quiver-conn',
      body,
    })
    expect(result.subscriptionId).toBe(SUBSCRIPTION)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe(COLLECTION)
    expect(calls[0]?.method).toBe('POST')
    expect(calls[0]?.headers['X-Idempotent-ID']?.length).toBeGreaterThanOrEqual(30)
    expect(calls[0]?.headers['X-Api-Version']).toBe('1.0')
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual(body)
  })

  it('updates with If-Match from the GET ETag and the id in the body', async () => {
    const calls = stubHimsa((call) =>
      call.method === 'GET'
        ? new Response(JSON.stringify({ eventSubscriptionId: SUBSCRIPTION }), {
            headers: { ETag: '"v7"', 'content-type': 'application/json' },
          })
        : Response.json({ eventSubscriptionId: SUBSCRIPTION }),
    )
    await client().upsertEventSubscription({
      apiBaseUrl: BASE,
      tenantId: TENANT,
      subscriptionId: SUBSCRIPTION,
      name: 'quiver-conn',
      body,
    })
    expect(calls.map((call) => call.method)).toEqual(['GET', 'PUT'])
    const put = calls[1]
    expect(put?.url).toBe(`${COLLECTION}/${SUBSCRIPTION}`)
    expect(put?.headers['If-Match']).toBe('"v7"')
    expect(JSON.parse(put?.body ?? '{}')).toEqual({ ...body, eventSubscriptionId: SUBSCRIPTION })
  })

  it('throws 404 when the saved subscription is gone, so the caller can POST again', async () => {
    stubHimsa(() => new Response('', { status: 404 }))
    const error = await client()
      .upsertEventSubscription({
        apiBaseUrl: BASE,
        tenantId: TENANT,
        subscriptionId: SUBSCRIPTION,
        name: 'quiver-conn',
        body,
      })
      .catch((err: unknown) => err)
    expect(error).toBeInstanceOf(NoahEsUpstreamError)
    expect((error as NoahEsUpstreamError).status).toBe(404)
  })

  it('adopts the subscription with the same name when the POST conflicts', async () => {
    const calls = stubHimsa((call) => {
      if (call.method === 'POST') return new Response('', { status: 409 })
      if (call.url.includes('/ByName/')) return Response.json({ eventSubscriptionId: SUBSCRIPTION })
      if (call.method === 'GET') {
        return new Response('{}', { headers: { ETag: '"v1"', 'content-type': 'application/json' } })
      }
      return Response.json({ eventSubscriptionId: SUBSCRIPTION })
    })
    const result = await client().upsertEventSubscription({
      apiBaseUrl: BASE,
      tenantId: TENANT,
      subscriptionId: null,
      name: 'quiver-conn',
      body,
    })
    expect(result.subscriptionId).toBe(SUBSCRIPTION)
    expect(calls.map((call) => `${call.method} ${call.url.replace(BASE, '')}`)).toEqual([
      `POST /${TENANT}/api/EventSubscriptions`,
      `GET /${TENANT}/api/EventSubscriptions/ByName/quiver-conn`,
      `GET /${TENANT}/api/EventSubscriptions/${SUBSCRIPTION}`,
      `PUT /${TENANT}/api/EventSubscriptions/${SUBSCRIPTION}`,
    ])
  })

  it('keeps the conflict when no subscription carries the name', async () => {
    stubHimsa((call) =>
      call.method === 'POST'
        ? new Response('', { status: 409 })
        : new Response('', { status: 404 }),
    )
    const error = await client()
      .upsertEventSubscription({
        apiBaseUrl: BASE,
        tenantId: TENANT,
        subscriptionId: null,
        name: 'quiver-conn',
        body,
      })
      .catch((err: unknown) => err)
    expect((error as NoahEsUpstreamError).status).toBe(409)
  })
})
