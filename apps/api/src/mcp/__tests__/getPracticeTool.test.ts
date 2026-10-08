import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Principal } from '../../types/principal'
import { describe, expect, it } from 'vitest'
import { getPracticeInputSchema } from '@quiver/types'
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

  it('stops on a cross-org denial and does not read locations', async () => {
    const urls: string[] = []
    const again = await executeGetPractice({
      ...base,
      input: { practiceSlug: 'Other' },
      handle: (req, res) => {
        urls.push(req.url ?? '')
        expect(req.headers['x-org-context']).toBe('other')
        respond({
          '/api/org-profile?ownerPracticeSlug=other': {
            status: 403,
            body: { type: '/problems/cross-org-denied', detail: 'hidden' },
          },
        })(req, res)
      },
    })
    expect(again).toEqual({ status: 403 })
    expect(urls).toEqual(['/api/org-profile?ownerPracticeSlug=other'])
  })

  it('filters owned rows and keeps a non-200 part', async () => {
    const outcome = await executeGetPractice({
      ...base,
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
        '/api/org-profile?ownerPracticeSlug=home': {
          status: 401,
          body: { type: '/problems/auth-required' },
        },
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

  it('reads a slug without an ops-scope pre-check and keeps the first principal', async () => {
    const outcome = await executeGetPractice({
      ...base,
      input: { practiceSlug: 'HOME' },
      handle: (req, res) => {
        const profile = (req.url ?? '').startsWith('/api/org-profile')
        ;(req as IncomingMessage & { principal?: Principal }).principal = {
          effectiveOrgId: profile ? 4 : 9,
          effectiveOrgSlug: profile ? 'home' : 'later',
        } as Principal
        respond({
          '/api/org-profile?ownerPracticeSlug=home': {
            status: 500,
            body: { type: '/problems/upstream-error' },
          },
          '/api/locations?ownerPracticeSlug=home': { body: { not: 'an array' } },
          '/api/operating-units?ownerPracticeSlug=home': { body: [] },
        })(req, res)
      },
    })
    expect(outcome.status).toBe(200)
    if (outcome.status !== 200) return
    expect(outcome.principal?.effectiveOrgId).toBe(4)
    expect(outcome.principal?.effectiveOrgSlug).toBe('home')
    expect(outcome.body.locations).toEqual({ not: 'an array' })
    expect(outcome.body.practice).toEqual({
      status: 500,
      problem: { type: '/problems/upstream-error' },
    })
    expect(getPracticeInputSchema.parse({ practiceSlug: 'AbC' })).toEqual({ practiceSlug: 'abc' })
  })

  it('uses the org-profile principal when the slug is omitted and denies a later cross-org part', async () => {
    const owned = await executeGetPractice({
      ...base,
      input: {},
      handle: (req, res) => {
        ;(req as IncomingMessage & { principal?: Principal }).principal = {
          effectiveOrgSlug: 'home',
          effectiveOrgId: 4,
        } as Principal
        respond({
          '/api/org-profile': { body: { id: 4 } },
          '/api/locations': { body: [{ ownerOrgSlug: 'home', name: 'HQ' }] },
          '/api/operating-units': { body: [] },
        })(req, res)
      },
    })
    expect(owned.status).toBe(200)
    if (owned.status !== 200) return
    expect(owned.principal?.effectiveOrgId).toBe(4)
    expect(owned.body.locations).toEqual([{ ownerOrgSlug: 'home', name: 'HQ' }])
    const deniedLater = await executeGetPractice({
      ...base,
      input: { practiceSlug: 'home' },
      handle: respond({
        '/api/org-profile?ownerPracticeSlug=home': { body: { id: 4 } },
        '/api/locations?ownerPracticeSlug=home': { body: [] },
        '/api/operating-units?ownerPracticeSlug=home': {
          status: 403,
          body: { type: '/problems/cross-org-denied' },
        },
      }),
    })
    expect(deniedLater).toEqual({ status: 403 })
  })

  it('embeds a denied practice list, a failed locations read, and an omitted input', async () => {
    const omittedInput = await executeGetPractice({
      ...base,
      input: undefined,
      handle: respond({
        '/api/org-profile': { status: 401, body: {} },
      }),
    })
    expect(omittedInput).toEqual({ status: 401 })
    const scopeCrossOrg = await executeGetPractice({
      ...base,
      input: {},
      handle: respond({
        '/api/org-profile': { status: 400, body: { type: '/problems/bad-request' } },
        '/api/ops-scope/practices': {
          status: 403,
          body: { type: '/problems/cross-org-denied' },
        },
      }),
    })
    expect(scopeCrossOrg).toEqual({ status: 403 })
    const scopeFailed = await executeGetPractice({
      ...base,
      input: {},
      handle: respond({
        '/api/org-profile': { status: 400, body: { type: '/problems/bad-request' } },
        '/api/ops-scope/practices': { status: 404, body: { type: '/problems/not-found' } },
      }),
    })
    expect(scopeFailed).toMatchObject({
      status: 200,
      body: {
        practices: { status: 404, problem: { type: '/problems/not-found' } },
      },
    })
    const locationsFailed = await executeGetPractice({
      ...base,
      input: { practiceSlug: 'home' },
      handle: respond({
        '/api/org-profile?ownerPracticeSlug=home': { body: { id: 4 } },
        '/api/locations?ownerPracticeSlug=home': {
          status: 500,
          body: { type: '/problems/upstream' },
        },
        '/api/operating-units?ownerPracticeSlug=home': { body: [] },
      }),
    })
    expect(locationsFailed.status).toBe(200)
    if (locationsFailed.status !== 200) return
    expect(locationsFailed.body.locations).toEqual({
      status: 500,
      problem: { type: '/problems/upstream' },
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
