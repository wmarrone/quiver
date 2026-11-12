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

function stamp(req: IncomingMessage, slug: string, id = 4): void {
  ;(req as IncomingMessage & { principal?: Principal }).principal = {
    effectiveOrgId: id,
    effectiveOrgSlug: slug,
  } as Principal
}

describe('executeGetPractice', () => {
  const base = {
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.8',
  }

  it('rejects a malformed slug before composition', async () => {
    let calls = 0
    const outcome = await executeGetPractice({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { practiceSlug: 'has space' },
      handle: () => {
        calls += 1
      },
    })
    expect(outcome).toEqual({
      kind: 'invalid',
      detail: 'practiceSlug must be 1–24 alphanumeric characters',
    })
    expect(calls).toBe(0)
    await expect(
      executeGetPractice({
        actingOrgId: null,
        effectiveActingOrgId: 1,
        ...base,
        input: {},
        handle: () => {
          throw 'boom'
        },
      }),
    ).rejects.toThrow('compose failed')
    await expect(
      executeGetPractice({
        actingOrgId: null,
        effectiveActingOrgId: 1,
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
      actingOrgId: null,
      effectiveActingOrgId: 1,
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
    expect(again).toEqual({ kind: 'denied', principal: null })
    expect(urls).toEqual(['/api/org-profile?ownerPracticeSlug=other'])
  })

  it('filters owned rows by the composed slug and keeps a non-200 part', async () => {
    const outcome = await executeGetPractice({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { practiceSlug: 'home' },
      handle: (req, res) => {
        stamp(req, 'member', 9)
        respond({
          '/api/org-profile?ownerPracticeSlug=home': { body: { id: 4, name: 'Home', orgId: 4 } },
          '/api/locations?ownerPracticeSlug=home': {
            body: [
              { ownerOrgSlug: 'member', name: 'HQ' },
              { ownerOrgSlug: 'home', name: 'Elsewhere' },
            ],
          },
          '/api/operating-units?ownerPracticeSlug=home': {
            status: 403,
            body: { type: '/problems/forbidden' },
          },
        })(req, res)
      },
    })
    expect(outcome.kind).toBe('failed')
    if (outcome.kind !== 'failed') return
    expect(outcome.body).toMatchObject({ practice: { name: 'Home' } })
    expect(JSON.stringify(outcome.body)).not.toContain('"id"')
    expect((outcome.body as { locations: unknown }).locations).toEqual([
      { ownerOrgSlug: 'member', name: 'HQ' },
    ])
    expect((outcome.body as { operatingUnits: unknown }).operatingUnits).toEqual({
      status: 403,
      problem: { type: '/problems/forbidden', status: 403 },
    })
  })

  it('fails closed when the composed principal or its slug is missing', async () => {
    const urls: string[] = []
    const missing = await executeGetPractice({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { practiceSlug: 'home' },
      handle: (req, res) => {
        urls.push(req.url ?? '')
        respond({
          '/api/org-profile?ownerPracticeSlug=home': { body: { id: 4, name: 'Home' } },
          '/api/locations?ownerPracticeSlug=home': { body: [{ ownerOrgSlug: 'home', name: 'HQ' }] },
        })(req, res)
      },
    })
    expect(missing).toEqual({ kind: 'internal' })
    expect(urls).toEqual(['/api/org-profile?ownerPracticeSlug=home'])
    const blank = await executeGetPractice({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req, '')
        respond({ '/api/org-profile': { body: { id: 4 } } })(req, res)
      },
    })
    expect(blank).toEqual({ kind: 'internal' })
  })

  it('returns only the profile problem when the default profile is 400 and stops on 401', async () => {
    const urls: string[] = []
    const omitted = await executeGetPractice({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        urls.push(req.url ?? '')
        stamp(req, 'home')
        respond({
          '/api/org-profile': { status: 400, body: { type: '/problems/bad-request' } },
          '/api/ops-scope/practices': { body: { practices: [], selfOrgSlug: 'home' } },
        })(req, res)
      },
    })
    expect(urls).toEqual(['/api/org-profile'])
    expect(omitted).toEqual({
      kind: 'failed',
      principal: { effectiveOrgId: 4, effectiveOrgSlug: 'home' },
      body: {
        practice: { status: 400, problem: { type: '/problems/bad-request', status: 400 } },
      },
    })
    const unauthorized = await executeGetPractice({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { practiceSlug: 'home' },
      handle: respond({
        '/api/org-profile?ownerPracticeSlug=home': {
          status: 401,
          body: { type: '/problems/auth-required' },
        },
      }),
    })
    expect(unauthorized).toEqual({ kind: 'unauthorized' })
    const profileDenied = await executeGetPractice({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: respond({
        '/api/org-profile': { status: 401, body: {} },
      }),
    })
    expect(profileDenied).toEqual({ kind: 'unauthorized' })
    const locationsDenied = await executeGetPractice({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req, 'home')
        respond({
          '/api/org-profile': { body: { id: 1 } },
          '/api/locations': { status: 401, body: {} },
          '/api/operating-units': { body: [] },
        })(req, res)
      },
    })
    expect(locationsDenied).toEqual({ kind: 'unauthorized' })
  })

  it('reads a slug without an ops-scope pre-check and keeps the first principal', async () => {
    const outcome = await executeGetPractice({
      actingOrgId: null,
      effectiveActingOrgId: 1,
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
    expect(outcome.kind).toBe('failed')
    if (outcome.kind !== 'failed') return
    expect(outcome.principal?.effectiveOrgId).toBe(4)
    expect(outcome.principal?.effectiveOrgSlug).toBe('home')
    expect(outcome.body).toMatchObject({
      locations: { status: 500, problem: { type: '/problems/internal-error' } },
      practice: { status: 500, problem: { type: '/problems/upstream-error' } },
    })
    expect(JSON.stringify(outcome.body)).not.toContain('an array')
    expect(getPracticeInputSchema.parse({ practiceSlug: 'AbC' })).toEqual({ practiceSlug: 'abc' })
  })

  it('uses the org-profile principal when the slug is omitted and denies a later cross-org part', async () => {
    const owned = await executeGetPractice({
      actingOrgId: null,
      effectiveActingOrgId: 1,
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
    expect(owned.kind).toBe('ok')
    if (owned.kind !== 'ok') return
    expect(owned.principal?.effectiveOrgId).toBe(4)
    expect(owned.body).toMatchObject({
      locations: [{ ownerOrgSlug: 'home', name: 'HQ' }],
    })
    const deniedLater = await executeGetPractice({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { practiceSlug: 'home' },
      handle: (req, res) => {
        stamp(req, 'home')
        respond({
          '/api/org-profile?ownerPracticeSlug=home': { body: { id: 4 } },
          '/api/locations?ownerPracticeSlug=home': { body: [] },
          '/api/operating-units?ownerPracticeSlug=home': {
            status: 403,
            body: { type: '/problems/cross-org-denied' },
          },
        })(req, res)
      },
    })
    expect(deniedLater).toEqual({
      kind: 'denied',
      principal: { effectiveOrgId: 4, effectiveOrgSlug: 'home' },
    })
  })

  it('keeps the other parts when a locations read fails, and stops on 401', async () => {
    const omittedInput = await executeGetPractice({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: undefined,
      handle: respond({
        '/api/org-profile': { status: 401, body: {} },
      }),
    })
    expect(omittedInput).toEqual({ kind: 'unauthorized' })
    const locationsFailed = await executeGetPractice({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { practiceSlug: 'home' },
      handle: (req, res) => {
        stamp(req, 'home')
        respond({
          '/api/org-profile?ownerPracticeSlug=home': { body: { id: 4 } },
          '/api/locations?ownerPracticeSlug=home': {
            status: 500,
            body: { type: '/problems/upstream' },
          },
          '/api/operating-units?ownerPracticeSlug=home': { body: [] },
        })(req, res)
      },
    })
    expect(locationsFailed.kind).toBe('failed')
    if (locationsFailed.kind !== 'failed') return
    expect(locationsFailed.body).toEqual({
      practice: {},
      locations: { status: 500, problem: { type: '/problems/upstream', status: 500 } },
      operatingUnits: [],
    })
  })

  it('destroys the composed response when an inner call exceeds the timeout', async () => {
    await expect(
      executeGetPractice({
        actingOrgId: null,
        effectiveActingOrgId: 1,
        ...base,
        input: {},
        timeoutMs: 20,
        handle: () => undefined,
      }),
    ).rejects.toThrow('compose timeout')
  })
})
