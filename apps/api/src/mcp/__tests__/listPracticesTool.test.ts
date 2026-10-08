import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it } from 'vitest'
import { executeListPractices } from '../listPracticesTool'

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
    effectiveOrgSlug: 'home',
  }

  it('rejects practiceSlug before any composed call', async () => {
    let calls = 0
    const outcome = await executeListPractices({
      ...base,
      input: { practiceSlug: 'home' },
      handle: () => {
        calls += 1
      },
    })
    expect(outcome).toEqual({
      kind: 'invalid',
      detail: 'list_practices does not accept arguments',
    })
    expect(calls).toBe(0)
  })

  it('projects slug, name, and id and does not send X-Org-Context', async () => {
    let header: unknown
    const outcome = await executeListPractices({
      ...base,
      input: {},
      handle: (req, res) => {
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
    expect(practices).toEqual([{ slug: 'home', name: 'Home', id: 4 }])
    expect(Object.keys(practices[0] ?? {})).toEqual(['slug', 'name', 'id'])
  })

  it('returns unauthorized, denial, and an unreadable list without projecting', async () => {
    const unauthorized = await executeListPractices({
      ...base,
      input: {},
      handle: (_req, res) => {
        res.statusCode = 401
        res.end('{}')
      },
    })
    expect(unauthorized).toEqual({ kind: 'unauthorized' })
    const denied = await executeListPractices({
      ...base,
      input: {},
      handle: respond({ type: '/problems/cross-org-denied' }, 403),
    })
    expect(denied).toEqual({ kind: 'denied' })
    const bad = await executeListPractices({
      ...base,
      input: {},
      handle: respond({ practices: [{ orgSlug: 'home' }] }),
    })
    expect(bad).toEqual({ kind: 'invalid', detail: 'The practice list could not be read.' })
    const down = await executeListPractices({
      ...base,
      input: {},
      handle: respond({ type: '/problems/not-found' }, 404),
    })
    expect(down).toEqual({ kind: 'invalid', detail: 'The practice list could not be read.' })
  })

  it('reads an omitted input and rejects a body that is not a practice list', async () => {
    const omitted = await executeListPractices({
      ...base,
      input: undefined,
      handle: respond({ practices: [] }),
    })
    expect(omitted).toEqual({ kind: 'ok', body: { practices: [] }, principal: null })
    const notRecord = await executeListPractices({
      ...base,
      input: {},
      handle: respond(['nope']),
    })
    expect(notRecord).toEqual({ kind: 'invalid', detail: 'The practice list could not be read.' })
    const notArray = await executeListPractices({
      ...base,
      input: {},
      handle: respond({ practices: { slug: 'home' } }),
    })
    expect(notArray).toEqual({ kind: 'invalid', detail: 'The practice list could not be read.' })
    const badRow = await executeListPractices({
      ...base,
      input: {},
      handle: respond({ practices: [null] }),
    })
    expect(badRow).toEqual({ kind: 'invalid', detail: 'The practice list could not be read.' })
  })
})
