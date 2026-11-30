import { getIwmsRecordInputSchema, listIwmsRecordsInputSchema } from '@quiver/types'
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

  it('denies a cross-org composed read and a revoked membership without returning rows', async () => {
    const cross = await executeListIwmsRecords(
      ctx({
        input: { resource: 'location_tag' },
        handle: respond(403, {
          type: '/problems/cross-org-denied',
          title: 'Cross-organization access denied',
          status: 403,
        }),
      }),
    )
    expect(cross).toMatchObject({ kind: 'denied' })
    expect(cross).not.toHaveProperty('unavailable')
    const revoked = await executeListIwmsRecords(
      ctx({
        input: { resource: 'location_tag' },
        handle: respond(403, {
          type: '/problems/active-org-unavailable',
          title: 'Active organization no longer available',
          status: 403,
        }),
      }),
    )
    expect(revoked).toMatchObject({ kind: 'denied', unavailable: true })
  })

  it('rejects a filter the resource does not accept before composition', () => {
    expect(
      listIwmsRecordsInputSchema.safeParse({ resource: 'contact', type: 'physical' }).success,
    ).toBe(false)
  })

  it('rejects practiceSlug and does not send X-Org-Context', async () => {
    expect(
      listIwmsRecordsInputSchema.safeParse({ resource: 'contact', practiceSlug: 'member' }).success,
    ).toBe(false)
    const seen: IncomingMessage[] = []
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

  it('rejects org_profile on get and a bad location type', () => {
    const profile = getIwmsRecordInputSchema.safeParse({ resource: 'org_profile', slug: 'abc' })
    expect(profile.success).toBe(false)
    expect(
      listIwmsRecordsInputSchema.safeParse({ resource: 'location', type: 'orbit' }).success,
    ).toBe(false)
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

  // The handle is stubbed: this proves the tool passes the fields through. QVR-178-API-01 and
  // -API-02 prove the routes return them. Keep both halves.
  it('QVR-178-MCP-01 keeps vendor and contact names on contract and license reads', async () => {
    const names = {
      vendorSlug: 'childvendor',
      vendorName: 'Child Lease Co',
      vendorDeactivated: true,
      contactSlug: 'childcontact',
      contactName: 'Pat Example',
      contactTitle: 'Office Manager',
      contactDeactivated: false,
    }
    const listed = await executeListIwmsRecords(
      ctx({
        input: { resource: 'vendor_contract' },
        handle: respond(200, [{ slug: 'lease1', ...names }]),
      }),
    )
    expect(listed).toMatchObject({ kind: 'ok', body: { body: [names] } })
    const { vendorSlug: _v, vendorName: _n, vendorDeactivated: _d, ...contactNames } = names
    const got = await executeGetIwmsRecord(
      ctx({
        input: { resource: 'ops_license', slug: 'lic1' },
        handle: respond(200, { slug: 'lic1', ...contactNames }),
      }),
    )
    expect(got).toMatchObject({ kind: 'ok', body: { body: contactNames } })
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
    expect(listIwmsRecordsInputSchema.safeParse(undefined).success).toBe(false)
    expect(getIwmsRecordInputSchema.safeParse(undefined).success).toBe(false)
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
