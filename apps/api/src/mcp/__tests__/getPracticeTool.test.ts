import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it } from 'vitest'
import { createComposedRequest, isComposedRequest } from '../composeRequest'
import { executeGetPractice } from '../getPracticeTool'

function respond(
  routes: Record<string, { status?: number; body: unknown }>,
  seen: IncomingMessage[] = [],
) {
  return (req: IncomingMessage, res: ServerResponse) => {
    seen.push(req)
    const hit = routes[req.url ?? ''] ?? { status: 500, body: { missing: req.url } }
    res.statusCode = hit.status ?? 200
    const body = hit.body
    if (typeof body === 'string') res.end(body)
    else res.end(JSON.stringify(body))
  }
}

describe('createComposedRequest', () => {
  it('marks the request, copies the outer IP, and omits cookies', async () => {
    const composed = createComposedRequest({
      url: '/api/org-profile?ownerPracticeSlug=abc',
      authorization: 'Bearer tok',
      remoteAddress: '203.0.113.8',
      xOrgContext: 'practice',
    })
    expect(isComposedRequest(composed.req)).toBe(true)
    expect(isComposedRequest({})).toBe(false)
    expect(composed.req.headers.authorization).toBe('Bearer tok')
    expect(composed.req.headers['x-forwarded-for']).toBe('203.0.113.8')
    expect(composed.req.headers['x-org-context']).toBe('practice')
    expect(composed.req.headers.cookie).toBeUndefined()
    composed.res.write('{"a":')
    composed.res.end('1}')
    await expect(composed.done).resolves.toEqual({ status: 200, body: { a: 1 } })
    const text = createComposedRequest({
      url: '/api/locations',
      authorization: 'Bearer tok',
      remoteAddress: '203.0.113.8',
    })
    text.res.statusCode = 200
    text.res.end('not-json')
    await expect(text.done).resolves.toEqual({ status: 200, body: 'not-json' })
    const empty = createComposedRequest({
      url: '/api/locations',
      authorization: 'Bearer tok',
      remoteAddress: '203.0.113.8',
    })
    empty.res.end()
    await expect(empty.done).resolves.toEqual({ status: 200, body: null })
    const socket = createComposedRequest({
      url: '/api/locations',
      authorization: 'Bearer tok',
      remoteAddress: '203.0.113.9',
    })
    socket.req.socket.write('ping')
    socket.req.socket.read()
    socket.res.end('{"ok":true}', () => undefined)
    await socket.done
    const encoded = createComposedRequest({
      url: '/api/locations',
      authorization: 'Bearer tok',
      remoteAddress: '203.0.113.9',
    })
    encoded.res.statusCode = 0
    expect(() => encoded.res.end('plain', 'utf8', () => undefined)).toThrow(/status code/)
    await expect(encoded.done).resolves.toMatchObject({ status: 200, body: 'plain' })
  })
})

describe('executeGetPractice', () => {
  const base = {
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.8',
    effectiveOrgSlug: 'home',
  }

  it('rejects a malformed slug before composition', async () => {
    let calls = 0
    const outcome = await executeGetPractice({
      ...base,
      input: { practiceSlug: 'has space' },
      handle: () => {
        calls += 1
      },
    })
    expect(outcome).toEqual({
      status: 400,
      detail: 'practiceSlug must be 1–24 alphanumeric characters',
    })
    expect(calls).toBe(0)
    await expect(
      executeGetPractice({
        ...base,
        input: {},
        handle: () => {
          throw 'boom'
        },
      }),
    ).rejects.toThrow('compose failed')
    await expect(
      executeGetPractice({
        ...base,
        input: {},
        handle: () => {
          throw new Error('handler failed')
        },
      }),
    ).rejects.toThrow('handler failed')
  })

  it('returns 404 when the slug is outside the caller scope and does not read locations', async () => {
    const urls: string[] = []
    const again = await executeGetPractice({
      ...base,
      input: { practiceSlug: 'other' },
      handle: (req, res) => {
        urls.push(req.url ?? '')
        respond({
          '/api/ops-scope/practices': {
            body: { practices: [{ orgSlug: 'home' }], selfOrgSlug: 'home' },
          },
        })(req, res)
      },
    })
    expect(again).toEqual({ status: 404, detail: 'Practice not found: other' })
    expect(urls).toEqual(['/api/ops-scope/practices'])
  })

  it('filters owned rows and keeps a non-200 part', async () => {
    const outcome = await executeGetPractice({
      ...base,
      xOrgContext: 'home',
      input: { practiceSlug: 'home' },
      handle: respond({
        '/api/ops-scope/practices': {
          body: { practices: [{ orgSlug: 'home', isSelf: true }], selfOrgSlug: 'home' },
        },
        '/api/org-profile?ownerPracticeSlug=home': { body: { id: 4, name: 'Home', orgId: 4 } },
        '/api/locations?ownerPracticeSlug=home': {
          body: [
            { ownerOrgSlug: 'home', name: 'HQ' },
            { ownerOrgSlug: 'other', name: 'Elsewhere' },
          ],
        },
        '/api/operating-units?ownerPracticeSlug=home': {
          status: 403,
          body: { type: '/problems/forbidden' },
        },
      }),
    })
    expect(outcome.status).toBe(200)
    if (outcome.status !== 200) return
    expect(outcome.body.practice).toMatchObject({ id: 4, name: 'Home' })
    expect(outcome.body.locations).toEqual([{ ownerOrgSlug: 'home', name: 'HQ' }])
    expect(outcome.body.operatingUnits).toEqual({
      status: 403,
      problem: { type: '/problems/forbidden' },
    })
  })

  it('returns the practice list when the default profile is 400 and stops on 401', async () => {
    const omitted = await executeGetPractice({
      ...base,
      input: {},
      handle: respond({
        '/api/org-profile': { status: 400, body: { type: '/problems/bad-request' } },
        '/api/ops-scope/practices': { body: { practices: [], selfOrgSlug: 'home' } },
      }),
    })
    expect(omitted).toMatchObject({
      status: 200,
      body: {
        practice: { status: 400, problem: { type: '/problems/bad-request' } },
        practices: { practices: [], selfOrgSlug: 'home' },
      },
    })
    const unauthorized = await executeGetPractice({
      ...base,
      input: { practiceSlug: 'home' },
      handle: respond({
        '/api/ops-scope/practices': { status: 401, body: { type: '/problems/auth-required' } },
      }),
    })
    expect(unauthorized).toEqual({ status: 401 })
    const scopeDenied = await executeGetPractice({
      ...base,
      input: {},
      handle: respond({
        '/api/org-profile': { status: 400, body: { type: '/problems/bad-request' } },
        '/api/ops-scope/practices': { status: 401, body: {} },
      }),
    })
    expect(scopeDenied).toEqual({ status: 401 })
    const profileDenied = await executeGetPractice({
      ...base,
      input: {},
      handle: respond({
        '/api/org-profile': { status: 401, body: {} },
      }),
    })
    expect(profileDenied).toEqual({ status: 401 })
    const locationsDenied = await executeGetPractice({
      ...base,
      input: {},
      handle: respond({
        '/api/org-profile': { body: { id: 1 } },
        '/api/locations': { status: 401, body: {} },
        '/api/operating-units': { body: [] },
      }),
    })
    expect(locationsDenied).toEqual({ status: 401 })
  })

  it('accepts the caller self practice when the list marks isSelf', async () => {
    const outcome = await executeGetPractice({
      ...base,
      input: { practiceSlug: 'home' },
      handle: respond({
        '/api/ops-scope/practices': {
          body: { practices: [{ orgSlug: 'other', isSelf: true }], selfOrgSlug: 'home' },
        },
        '/api/org-profile?ownerPracticeSlug=home': {
          status: 500,
          body: { type: '/problems/upstream-error' },
        },
        '/api/locations?ownerPracticeSlug=home': { body: { not: 'an array' } },
        '/api/operating-units?ownerPracticeSlug=home': { body: [] },
      }),
    })
    expect(outcome.status).toBe(200)
    if (outcome.status !== 200) return
    expect(outcome.body.locations).toEqual({ not: 'an array' })
    expect(outcome.body.practice).toEqual({
      status: 500,
      problem: { type: '/problems/upstream-error' },
    })
  })

  it('destroys the composed response when an inner call exceeds the timeout', async () => {
    await expect(
      executeGetPractice({
        ...base,
        input: {},
        timeoutMs: 20,
        handle: () => undefined,
      }),
    ).rejects.toThrow('compose timeout')
  })
})
