import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Principal } from '../../types/principal'
import { executeGetIwmsRecord } from '../getIwmsRecordTool'
import { IWMS_LIST_TRUNCATION_HINT } from '../iwmsListCap'
import { iwmsGetPath, iwmsListPath } from '../iwmsReadTool'
import { executeListIwmsRecords } from '../listIwmsRecordsTool'
import type { McpToolContext } from '../mcpToolContract'

function respond(status: number, body: unknown, seen: IncomingMessage[] = []) {
  return (req: IncomingMessage, res: ServerResponse) => {
    seen.push(req)
    ;(req as IncomingMessage & { principal?: Principal }).principal = {
      effectiveOrgId: 4,
      effectiveOrgSlug: 'homeorg',
    } as Principal
    res.statusCode = status
    res.end(JSON.stringify(body))
  }
}

function ctx(
  partial: Partial<McpToolContext> & Pick<McpToolContext, 'handle' | 'input'>,
): McpToolContext {
  return {
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.10',
    actingOrgId: null,
    effectiveActingOrgId: 3,
    ...partial,
  }
}

describe('IWMS read tools', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('rejects a filter the resource does not accept before composition', async () => {
    const seen: IncomingMessage[] = []
    const outcome = await executeListIwmsRecords(
      ctx({
        input: { resource: 'contact', type: 'physical' },
        handle: respond(200, [], seen),
      }),
    )
    expect(outcome.kind).toBe('invalid')
    expect(seen).toHaveLength(0)
  })

  it('rejects practiceSlug and does not send X-Org-Context', async () => {
    const seen: IncomingMessage[] = []
    const rejected = await executeListIwmsRecords(
      ctx({
        input: { resource: 'contact', practiceSlug: 'member' },
        handle: respond(200, [], seen),
      }),
    )
    expect(rejected.kind).toBe('invalid')
    expect(seen).toHaveLength(0)
    const listed = await executeListIwmsRecords(
      ctx({
        input: { resource: 'contact' },
        handle: respond(200, [{ slug: 'netcontact' }], seen),
      }),
    )
    expect(listed).toMatchObject({
      kind: 'ok',
      audit: { iwmsResource: 'contact' },
      body: { body: [{ slug: 'netcontact' }], truncated: false, hint: null },
    })
    expect(seen[0]?.headers['x-org-context']).toBeUndefined()
    expect(seen[0]?.url).toBe('/api/contacts')
  })

  it('returns the route problem and the resource on a feature-gate error', async () => {
    const problem = { type: '/problems/forbidden', title: 'Access denied', status: 403 }
    const outcome = await executeListIwmsRecords(
      ctx({
        input: { resource: 'equipment' },
        handle: respond(403, problem),
      }),
    )
    expect(outcome).toMatchObject({
      kind: 'failed',
      body: { status: 403, problem },
      audit: { iwmsResource: 'equipment' },
    })
  })

  it('fails closed when the composed principal is missing', async () => {
    const outcome = await executeGetIwmsRecord(
      ctx({
        input: { resource: 'location', slug: 'AbC' },
        handle: (_req, res) => {
          res.statusCode = 200
          res.end('[]')
        },
      }),
    )
    expect(outcome.kind).toBe('internal')
  })

  it('rejects org_profile on get and a bad location type', async () => {
    const seen: IncomingMessage[] = []
    const profile = await executeGetIwmsRecord(
      ctx({ input: { resource: 'org_profile', slug: 'abc' }, handle: respond(200, {}, seen) }),
    )
    const badType = await executeListIwmsRecords(
      ctx({
        input: { resource: 'location', type: 'orbit' },
        handle: respond(200, [], seen),
      }),
    )
    expect(profile).toEqual({
      kind: 'invalid',
      detail:
        'Read an org_profile with list_iwms_records, not get_iwms_record. The profile returns a slug, and that slug is not a get argument. A network that is not a practice group sends ownerPracticeSlug on the list.',
    })
    expect(badType.kind).toBe('invalid')
    expect(seen).toHaveLength(0)
  })

  it('wraps one record and lowercases the slug', async () => {
    const seen: IncomingMessage[] = []
    const outcome = await executeGetIwmsRecord(
      ctx({
        input: { resource: 'vendor', slug: 'AbC' },
        handle: respond(200, { slug: 'abc' }, seen),
      }),
    )
    expect(seen[0]?.url).toBe('/api/vendors/abc')
    expect(outcome).toMatchObject({
      kind: 'ok',
      body: { body: { slug: 'abc' }, truncated: false, hint: null },
    })
  })

  it('throws on the compose timeout so the router writes no audit row', async () => {
    vi.useFakeTimers()
    const pending = executeListIwmsRecords(
      ctx({
        input: { resource: 'contact' },
        timeoutMs: 8_000,
        handle: () => undefined,
      }),
    )
    const assertion = expect(pending).rejects.toThrow('compose timeout')
    await vi.advanceTimersByTimeAsync(8_000)
    await assertion
  })

  it('forwards only the filters the resource accepts and never an org header', async () => {
    const seen: IncomingMessage[] = []
    const outcome = await executeListIwmsRecords(
      ctx({
        input: {
          resource: 'document',
          includeDeactivated: true,
          scope: 'org',
          hostType: 'location',
          hostSlug: 'north',
          ownerPracticeSlug: 'homeorg',
        },
        handle: respond(200, [], seen),
      }),
    )
    expect(outcome.kind).toBe('ok')
    expect(seen[0]?.headers['x-org-context']).toBeUndefined()
    expect(seen[0]?.url).toBe(
      '/api/documents?includeDeactivated=true&scope=org&hostType=location&hostSlug=north&ownerPracticeSlug=homeorg',
    )
    const equipment = await executeListIwmsRecords(
      ctx({
        input: { resource: 'equipment', category: 'audiology', includeDeactivated: false },
        handle: respond(200, [], seen),
      }),
    )
    expect(equipment.kind).toBe('ok')
    expect(seen[1]?.url).toBe('/api/equipment?category=audiology')
    const locations = await executeListIwmsRecords(
      ctx({
        input: { resource: 'location', type: 'physical' },
        handle: respond(200, [], seen),
      }),
    )
    expect(locations.kind).toBe('ok')
    expect(seen[2]?.url).toBe('/api/locations?type=physical')
  })

  it('appends includeDeactivated on get only when it is true', async () => {
    const seen: IncomingMessage[] = []
    const outcome = await executeGetIwmsRecord(
      ctx({
        input: { resource: 'location', slug: 'abc', includeDeactivated: true },
        handle: respond(200, { slug: 'abc' }, seen),
      }),
    )
    expect(outcome.kind).toBe('ok')
    expect(seen[0]?.url).toBe('/api/locations/abc?includeDeactivated=true')
    expect(iwmsGetPath('org_profile', 'abc', true)).toBe('/api/org-profile/abc')
    expect(iwmsListPath({ resource: 'org_profile' })).toBe('/api/org-profile')
    expect(iwmsListPath({ resource: 'org_profile', ownerPracticeSlug: 'practice1' })).toBe(
      '/api/org-profile?ownerPracticeSlug=practice1',
    )
  })

  it('returns unauthorized on 401 and internal when the org slug is empty', async () => {
    const unauthorized = await executeListIwmsRecords(
      ctx({
        input: { resource: 'vendor' },
        handle: respond(401, { status: 401 }),
      }),
    )
    expect(unauthorized.kind).toBe('unauthorized')
    const empty = await executeGetIwmsRecord(
      ctx({
        input: { resource: 'contact', slug: 'abc' },
        handle: (req, res) => {
          ;(req as IncomingMessage & { principal?: Principal }).principal = {
            effectiveOrgSlug: '',
          } as Principal
          res.statusCode = 200
          res.end('{}')
        },
      }),
    )
    expect(empty.kind).toBe('internal')
    const missingInput = await executeListIwmsRecords(
      ctx({
        input: undefined,
        handle: respond(200, []),
      }),
    )
    const missingGet = await executeGetIwmsRecord(
      ctx({
        input: undefined,
        handle: respond(200, []),
      }),
    )
    expect(missingInput.kind).toBe('invalid')
    expect(missingGet.kind).toBe('invalid')
  })

  it('uses the static hint when a list is cut', async () => {
    const rows = Array.from({ length: 2 }, () => ({ notes: 'n'.repeat(80_000) }))
    const outcome = await executeListIwmsRecords(
      ctx({
        input: { resource: 'location_tag' },
        handle: respond(200, rows),
      }),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.body).toMatchObject({ truncated: true, hint: IWMS_LIST_TRUNCATION_HINT })
  })
})
