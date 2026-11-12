import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it } from 'vitest'
import type { Principal } from '../../types/principal'
import { executeListPractices, LIST_PRACTICES_UNREADABLE } from '../listPracticesTool'

function stamp(req: IncomingMessage, slug = 'home'): void {
  ;(req as IncomingMessage & { principal?: Principal }).principal = {
    effectiveOrgId: 4,
    effectiveOrgSlug: slug,
  } as Principal
}

function respond(body: unknown, status = 200) {
  return (req: IncomingMessage, res: ServerResponse) => {
    res.statusCode = status
    res.end(JSON.stringify(body))
    return req.url
  }
}

describe('executeListPractices', () => {
  const base = {
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.8',
  }

  it('rejects practiceSlug before any composed call', async () => {
    let calls = 0
    const outcome = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { practiceSlug: 'home' },
      handle: () => {
        calls += 1
      },
    })
    expect(outcome).toEqual({
      kind: 'invalid',
      detail: 'list_practices only accepts orgSlug',
    })
    expect(calls).toBe(0)
  })

  it('projects slug and name and does not send X-Org-Context', async () => {
    let header: unknown
    const outcome = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        header = req.headers['x-org-context']
        expect(req.url).toBe('/api/ops-scope/practices')
        respond({
          practices: [
            {
              orgId: 4,
              orgSlug: 'home',
              name: 'Home',
              ehrSystem: 1,
              ehrPracticeId: 'x',
              isSelf: true,
            },
          ],
          selfOrgId: 4,
          selfOrgSlug: 'home',
          selfName: 'Home',
          canOwnNetworkScope: false,
          operationalScopeOrgCount: 1,
        })(req, res)
      },
    })
    expect(header).toBeUndefined()
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    const practices = (outcome.body as { practices: Record<string, unknown>[] }).practices
    expect(practices).toEqual([{ slug: 'home', name: 'Home' }])
    expect(Object.keys(practices[0] ?? {})).toEqual(['slug', 'name'])
  })

  it('returns unauthorized, denial, and an unreadable list without projecting', async () => {
    const unauthorized = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (_req, res) => {
        res.statusCode = 401
        res.end('{}')
      },
    })
    expect(unauthorized).toEqual({ kind: 'unauthorized' })
    const denied = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: respond({ type: '/problems/cross-org-denied' }, 403),
    })
    expect(denied).toEqual({ kind: 'denied', principal: null })
    const bad = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond({ practices: [{ orgSlug: 'home' }] })(req, res)
      },
    })
    expect(bad).toEqual({ kind: 'invalid', detail: LIST_PRACTICES_UNREADABLE })
    const down = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond({ type: '/problems/not-found' }, 404)(req, res)
      },
    })
    expect(down).toEqual({
      kind: 'failed',
      principal: { effectiveOrgId: 4, effectiveOrgSlug: 'home' },
      body: { status: 404, problem: { type: '/problems/not-found', status: 404 } },
    })
    const forbidden = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond({ type: '/problems/forbidden' }, 403)(req, res)
      },
    })
    expect(forbidden).toEqual({
      kind: 'failed',
      principal: { effectiveOrgId: 4, effectiveOrgSlug: 'home' },
      body: { status: 403, problem: { type: '/problems/forbidden', status: 403 } },
    })
  })

  it('reads an omitted input and rejects a body that is not a practice list', async () => {
    const omitted = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: undefined,
      handle: (req, res) => {
        stamp(req)
        respond({ practices: [] })(req, res)
      },
    })
    expect(omitted.kind).toBe('ok')
    if (omitted.kind !== 'ok') return
    expect(omitted.body).toEqual({ practices: [] })
    const noPrincipal = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: respond({ practices: [] }),
    })
    expect(noPrincipal).toEqual({ kind: 'internal' })
    const blankSlug = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req, '')
        respond({ practices: [{ orgSlug: 'home', name: 'Home', orgId: 4 }] })(req, res)
      },
    })
    expect(blankSlug).toEqual({ kind: 'internal' })
    const primitive = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond('nope')(req, res)
      },
    })
    expect(primitive).toEqual({ kind: 'invalid', detail: LIST_PRACTICES_UNREADABLE })
    const notRecord = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond(['nope'])(req, res)
      },
    })
    expect(notRecord).toEqual({ kind: 'invalid', detail: LIST_PRACTICES_UNREADABLE })
    const notArray = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond({ practices: { slug: 'home' } })(req, res)
      },
    })
    expect(notArray).toEqual({ kind: 'invalid', detail: LIST_PRACTICES_UNREADABLE })
    const badRow = await executeListPractices({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond({ practices: [null] })(req, res)
      },
    })
    expect(badRow).toEqual({ kind: 'invalid', detail: LIST_PRACTICES_UNREADABLE })
  })
})
