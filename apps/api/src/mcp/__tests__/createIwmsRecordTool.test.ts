import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it, vi } from 'vitest'
import {
  IDEMPOTENCY_IN_PROGRESS,
  MemoryWriteIdempotency,
} from '../../services/assistant/assistantWriteIdempotency'
import { CREATE_IWMS_RECORD_DESCRIPTION, executeCreateIwmsRecord } from '../createIwmsRecordTool'
import {
  IDEMPOTENCY_KEY_RULE,
  MEMBERS_REPLACE_WARNING,
  NETWORK_OWNER_ON_UPDATE,
  NETWORK_OWNER_PRACTICE,
  ORG_PROFILE_REACTIVATION_WARNING,
  REPLACE_WHOLE_SET,
} from '../iwmsWriteCopy'
import { executeUpdateIwmsRecord, UPDATE_IWMS_RECORD_DESCRIPTION } from '../updateIwmsRecordTool'
import type { McpToolContext } from '../mcpToolContract'

function ctx(input: unknown, extra: Partial<McpToolContext> = {}): McpToolContext {
  return {
    handle: () => undefined,
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.10',
    input,
    writeAllowed: true,
    homeUserId: 7,
    actingOrgId: null,
    effectiveActingOrgId: 3,
    audit: async () => undefined,
    ...extra,
  }
}

const RETRY_SAME_KEY = /retry later with the same idempotency key and never start a new create/i

describe('IWMS write tools', () => {
  it('tells the agent to retry a 409 with the same key and never start a new create', () => {
    expect(CREATE_IWMS_RECORD_DESCRIPTION).toMatch(RETRY_SAME_KEY)
    const body = IDEMPOTENCY_IN_PROGRESS.body as {
      status: number
      problem: { type: string; title: string; status: number }
    }
    expect(body).toMatchObject({
      status: 409,
      problem: { type: '/problems/idempotency-in-progress', status: 409 },
    })
    expect(body.problem.title).toMatch(RETRY_SAME_KEY)
    expect(UPDATE_IWMS_RECORD_DESCRIPTION).not.toContain('idempotencyKey')
    expect(UPDATE_IWMS_RECORD_DESCRIPTION).toContain('An update does not take an idempotency key.')
    expect(CREATE_IWMS_RECORD_DESCRIPTION).toContain(REPLACE_WHOLE_SET)
    expect(UPDATE_IWMS_RECORD_DESCRIPTION).toContain(REPLACE_WHOLE_SET)
    expect(UPDATE_IWMS_RECORD_DESCRIPTION).toContain(MEMBERS_REPLACE_WARNING)
    expect(CREATE_IWMS_RECORD_DESCRIPTION).toContain(IDEMPOTENCY_KEY_RULE)
    expect(CREATE_IWMS_RECORD_DESCRIPTION).toContain(NETWORK_OWNER_PRACTICE)
    expect(UPDATE_IWMS_RECORD_DESCRIPTION).toContain(NETWORK_OWNER_ON_UPDATE)
    expect(UPDATE_IWMS_RECORD_DESCRIPTION).not.toContain(
      'This applies to location_tag, location, operating_unit, org_profile',
    )
    expect(UPDATE_IWMS_RECORD_DESCRIPTION).toContain('list_iwms_records')
    expect(UPDATE_IWMS_RECORD_DESCRIPTION).toContain(ORG_PROFILE_REACTIVATION_WARNING)
    expect(ORG_PROFILE_REACTIVATION_WARNING).toContain(
      'A practice profile that reads as empty may be a deactivated profile',
    )
  })

  it('rejects practiceSlug, an oversized data payload, and a read-only caller before composition', async () => {
    const handle = vi.fn()
    const audit = vi.fn()
    const denied = await executeCreateIwmsRecord(
      ctx(
        { resource: 'location_tag', data: { name: 'North' } },
        { writeAllowed: false, handle, audit },
      ),
    )
    expect(denied).toMatchObject({ kind: 'result', isError: true })
    const extra = await executeCreateIwmsRecord(
      ctx(
        { resource: 'location_tag', data: { name: 'North' }, practiceSlug: 'other' },
        { handle, audit },
      ),
    )
    expect(extra.kind).toBe('invalid')
    const huge = await executeCreateIwmsRecord(
      ctx({ resource: 'location_tag', data: { name: 'n'.repeat(20_000) } }, { handle, audit }),
    )
    expect(huge).toMatchObject({ kind: 'invalid' })
    const update = await executeUpdateIwmsRecord(
      ctx(
        { resource: 'location_tag', slug: 'tag1', data: { name: 'South' }, practiceSlug: 'x' },
        { handle, audit },
      ),
    )
    expect(update.kind).toBe('invalid')
    expect(handle).not.toHaveBeenCalled()
    expect(audit).not.toHaveBeenCalled()
  })

  it('returns the in-progress problem and does not compose', async () => {
    const store = new MemoryWriteIdempotency()
    await store.claim({
      userId: 7,
      key: 'same',
      resource: 'location_tag',
      dataHash: 'pending',
    })
    const handle = vi.fn()
    const first = await executeCreateIwmsRecord(
      ctx(
        { resource: 'location_tag', data: { name: 'North' }, idempotencyKey: 'same' },
        { handle, writeIdempotency: store, audit: vi.fn() },
      ),
    )
    expect(first).toMatchObject({
      kind: 'result',
      isError: true,
      body: { status: 409, problem: { type: '/problems/idempotency-in-progress', status: 409 } },
    })
    expect(handle).not.toHaveBeenCalled()
  })

  it('treats the same key under another org as a mismatch and replays it under the org that finished', async () => {
    const store = new MemoryWriteIdempotency()
    const input = {
      resource: 'location_tag',
      data: { name: 'North' },
      idempotencyKey: 'orgbind01',
    }
    const first = respond(201, { slug: 'tag1', name: 'North' })
    const created = await executeCreateIwmsRecord(
      ctx(input, { handle: first.handle, writeIdempotency: store, effectiveActingOrgId: 3 }),
    )
    expect(created).toMatchObject({ kind: 'result', isError: false })
    const otherHandle = vi.fn()
    const other = await executeCreateIwmsRecord(
      ctx(input, { handle: otherHandle, writeIdempotency: store, effectiveActingOrgId: 9 }),
    )
    expect(other).toMatchObject({
      kind: 'result',
      isError: true,
      body: { status: 422, problem: { type: '/problems/idempotency-mismatch', status: 422 } },
    })
    expect(otherHandle).not.toHaveBeenCalled()
    const replayHandle = vi.fn()
    const replay = await executeCreateIwmsRecord(
      ctx(input, { handle: replayHandle, writeIdempotency: store, effectiveActingOrgId: 3 }),
    )
    expect(replay).toMatchObject({ kind: 'result', isError: false })
    expect(replayHandle).not.toHaveBeenCalled()
  })

  it('returns 409 while the first create is still composing and writes no assistant.mcp row for that second call', async () => {
    const store = new MemoryWriteIdempotency()
    const audits: Array<Record<string, unknown>> = []
    let open: ServerResponse | undefined
    let started!: () => void
    const composing = new Promise<void>((resolve) => {
      started = resolve
    })
    const handle = (_req: IncomingMessage, res: ServerResponse) => {
      open = res
      started()
    }
    const input = {
      resource: 'location_tag',
      data: { name: 'North' },
      idempotencyKey: 'holdopen01',
    }
    const first = executeCreateIwmsRecord(
      ctx(input, {
        handle,
        writeIdempotency: store,
        audit: async (details) => {
          audits.push(details)
        },
      }),
    )
    await composing
    const secondHandle = vi.fn()
    const secondAudits: Array<Record<string, unknown>> = []
    const second = await executeCreateIwmsRecord(
      ctx(input, {
        handle: secondHandle,
        writeIdempotency: store,
        audit: async (details) => {
          secondAudits.push(details)
        },
      }),
    )
    expect(second).toMatchObject({
      kind: 'result',
      isError: true,
      body: { status: 409, problem: { type: '/problems/idempotency-in-progress', status: 409 } },
    })
    expect(secondHandle).not.toHaveBeenCalled()
    expect(secondAudits).toEqual([])
    expect(audits).toEqual([
      expect.objectContaining({ phase: 'attempt', mcpTool: 'create_iwms_record' }),
    ])
    open!.statusCode = 201
    open!.end('{"slug":"tag1","name":"North"}')
    const finished = await first
    expect(finished).toMatchObject({ kind: 'result', isError: false })
  })
})

function respond(status: number, body: unknown) {
  const requests: Array<{ method?: string; url?: string; body: string }> = []
  const handle = (req: IncomingMessage, res: ServerResponse) => {
    let text = ''
    req.on('data', (chunk: Buffer) => {
      text += chunk.toString('utf8')
    })
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, body: text })
      res.statusCode = status
      res.end(JSON.stringify(body))
    })
  }
  return { handle, requests }
}

const circular: Record<string, unknown> = {}
circular.self = circular

describe.each([
  ['create', executeCreateIwmsRecord, { resource: 'location_tag' }],
  ['update', executeUpdateIwmsRecord, { resource: 'location_tag', slug: 'tag1' }],
] as const)('%s_iwms_record input guards', (_name, execute, base) => {
  it('refuses a read-only connection before reading the input', async () => {
    const handle = vi.fn()
    const out = await execute(ctx(undefined, { writeAllowed: undefined, handle }))
    expect(out).toEqual({
      kind: 'result',
      body: { error: 'This connection cannot make changes.' },
      isError: true,
    })
    expect(handle).not.toHaveBeenCalled()
  })

  it.each([
    ['no input', undefined],
    ['a non-object input', 'location_tag'],
    ['no data key', { ...base }],
    ['data that serializes to nothing', { ...base, data: undefined }],
  ])('rejects %s as invalid arguments without composing', async (_label, input) => {
    const handle = vi.fn()
    const out = await execute(ctx(input, { handle }))
    expect(out.kind).toBe('invalid')
    expect(out).not.toMatchObject({ detail: 'data is larger than 16 KB' })
    expect(handle).not.toHaveBeenCalled()
  })

  it.each([
    ['larger than 16 KB', { name: 'n'.repeat(20_000) }],
    ['not serializable', circular],
  ])('treats data that is %s as over the cap', async (_label, data) => {
    const handle = vi.fn()
    const out = await execute(ctx({ ...base, data }, { handle }))
    expect(out).toEqual({ kind: 'invalid', detail: 'data is larger than 16 KB' })
    expect(handle).not.toHaveBeenCalled()
  })
})

describe('IWMS write tools compose the route', () => {
  it('creates without a key and targets the owner practice when one is named', async () => {
    const plain = respond(201, { slug: 'tag1', name: 'North' })
    const first = await executeCreateIwmsRecord(
      ctx({ resource: 'location_tag', data: { name: 'North' } }, { handle: plain.handle }),
    )
    expect(first).toMatchObject({ kind: 'result', isError: false })
    expect(plain.requests).toEqual([
      expect.objectContaining({
        method: 'POST',
        url: expect.stringContaining('/api/location-tags'),
      }),
    ])

    const owned = respond(201, { slug: 'tag2', name: 'South' })
    const second = await executeCreateIwmsRecord(
      ctx(
        { resource: 'location_tag', data: { name: 'South', ownerPracticeSlug: 'practice1' } },
        { handle: owned.handle },
      ),
    )
    expect(second).toMatchObject({ kind: 'result', isError: false })
    expect(JSON.parse(owned.requests[0]?.body ?? '{}')).toMatchObject({
      ownerPracticeSlug: 'practice1',
    })
  })

  it.each([
    ['no idempotency store', { writeIdempotency: undefined }],
    ['no home user', { writeIdempotency: new MemoryWriteIdempotency(), homeUserId: undefined }],
  ])('returns the internal error for a keyed create with %s', async (_label, extra) => {
    const handle = vi.fn()
    const out = await executeCreateIwmsRecord(
      ctx(
        { resource: 'location_tag', data: { name: 'North' }, idempotencyKey: 'key0001' },
        { handle, ...extra },
      ),
    )
    expect(out).toMatchObject({ kind: 'result', isError: true })
    expect(handle).not.toHaveBeenCalled()
  })

  it('updates through PATCH on the record slug', async () => {
    const route = respond(200, { slug: 'tag1', name: 'South' })
    const out = await executeUpdateIwmsRecord(
      ctx(
        { resource: 'location_tag', slug: 'tag1', data: { name: 'South' } },
        { handle: route.handle },
      ),
    )
    expect(out).toMatchObject({ kind: 'result', isError: false })
    expect(route.requests).toEqual([
      expect.objectContaining({
        method: 'PATCH',
        url: expect.stringContaining('/api/location-tags/tag1'),
        body: '{"name":"South"}',
      }),
    ])
  })

  it('names an unknown data field and a missing slug', async () => {
    const handle = vi.fn()
    const created = await executeCreateIwmsRecord(
      ctx({ resource: 'location_tag', data: { name: 'North', color: 'red' } }, { handle }),
    )
    expect(created).toEqual({
      kind: 'invalid',
      detail: 'color is not a field on this resource.',
    })
    const missingSlug = await executeUpdateIwmsRecord(
      ctx({ resource: 'location_tag', data: { name: 'South' } }, { handle }),
    )
    expect(missingSlug).toEqual({ kind: 'invalid', detail: 'location_tag requires a slug.' })
    const profileSlug = await executeUpdateIwmsRecord(
      ctx({ resource: 'org_profile', slug: 'abc', data: { notes: 'kept' } }, { handle }),
    )
    expect(profileSlug).toEqual({
      kind: 'invalid',
      detail:
        'Do not send slug for an org_profile update. The profile slug is not an update argument. Read the profile with list_iwms_records.',
    })
    expect(handle).not.toHaveBeenCalled()
  })

  it('names idempotencyKey when the key contains punctuation', async () => {
    const handle = vi.fn()
    const out = await executeCreateIwmsRecord(
      ctx(
        {
          resource: 'location_tag',
          data: { name: 'North' },
          idempotencyKey: '11111111-2222-3333-4444-555555555555',
        },
        { handle },
      ),
    )
    expect(out).toEqual({ kind: 'invalid', detail: IDEMPOTENCY_KEY_RULE })
    expect(handle).not.toHaveBeenCalled()
  })

  it.each([
    [
      'create',
      executeCreateIwmsRecord,
      { resource: 'location_tag', data: { name: 'North', extra: true } },
    ],
    ['create', executeCreateIwmsRecord, { resource: 'location_tag', data: {} }],
    [
      'update',
      executeUpdateIwmsRecord,
      { resource: 'location_tag', slug: 'tag1', data: { name: 'South', extra: true } },
    ],
    ['update', executeUpdateIwmsRecord, { resource: 'location_tag', slug: 'tag1', data: {} }],
  ] as const)(
    '%s rejects a route-schema failure before composition and writes no assistant.mcp row',
    async (_name, execute, input) => {
      const handle = vi.fn()
      const audit = vi.fn()
      const out = await execute(ctx(input, { handle, audit }))
      expect(out.kind).toBe('invalid')
      expect(handle).not.toHaveBeenCalled()
      expect(audit).not.toHaveBeenCalled()
    },
  )

  it.each([
    [
      'contact create',
      executeCreateIwmsRecord,
      {
        resource: 'contact',
        data: { firstName: 'Ada', lastName: 'Lovelace', ownerPracticeSlug: 'practice1' },
      },
    ],
    [
      'contact update',
      executeUpdateIwmsRecord,
      {
        resource: 'contact',
        slug: 'contact1',
        data: { firstName: 'Ada', ownerPracticeSlug: 'practice1' },
      },
    ],
    [
      'vendor create',
      executeCreateIwmsRecord,
      { resource: 'vendor', data: { name: 'North', ownerPracticeSlug: 'practice1' } },
    ],
    [
      'vendor update',
      executeUpdateIwmsRecord,
      {
        resource: 'vendor',
        slug: 'vendor1',
        data: { name: 'North', ownerPracticeSlug: 'practice1' },
      },
    ],
  ] as const)(
    'rejects ownerPracticeSlug on a %s before composition and writes no assistant.mcp row',
    async (_label, execute, input) => {
      const handle = vi.fn()
      const audit = vi.fn()
      const out = await execute(ctx(input, { handle, audit }))
      expect(out.kind).toBe('invalid')
      expect(handle).not.toHaveBeenCalled()
      expect(audit).not.toHaveBeenCalled()
    },
  )

  it('replays a vendor create whose raw data differs only by trim and defaults', async () => {
    const store = new MemoryWriteIdempotency()
    const first = respond(201, { slug: 'vendor1', name: 'North' })
    const created = await executeCreateIwmsRecord(
      ctx(
        { resource: 'vendor', data: { name: '  North  ' }, idempotencyKey: 'vendor01' },
        { handle: first.handle, writeIdempotency: store },
      ),
    )
    expect(created).toMatchObject({ kind: 'result', isError: false })
    const sent = JSON.parse(first.requests[0]?.body ?? '{}') as { name: string; country: string }
    expect(sent.name).toBe('North')
    expect(sent.country).toBe('US')

    const replayHandle = vi.fn()
    const replay = await executeCreateIwmsRecord(
      ctx(
        { resource: 'vendor', data: { name: 'North', country: 'us' }, idempotencyKey: 'vendor01' },
        { handle: replayHandle, writeIdempotency: store },
      ),
    )
    expect(replayHandle).not.toHaveBeenCalled()
    expect(replay).toEqual(created)

    const mismatchHandle = vi.fn()
    const mismatch = await executeCreateIwmsRecord(
      ctx(
        { resource: 'vendor', data: { name: 'South' }, idempotencyKey: 'vendor01' },
        { handle: mismatchHandle, writeIdempotency: store },
      ),
    )
    expect(mismatchHandle).not.toHaveBeenCalled()
    expect(mismatch).toMatchObject({
      kind: 'result',
      isError: true,
      body: { status: 422, problem: { type: '/problems/idempotency-mismatch', status: 422 } },
    })
  })
})

const SLUG_UPDATES = [
  ['location_tag', { name: 'South' }],
  ['location', { name: 'South' }],
  ['operating_unit', { name: 'South' }],
  ['contact', { firstName: 'Ada' }],
  ['vendor', { name: 'South' }],
  ['equipment', { notes: 'spare' }],
  ['vendor_contract', { notes: 'renewed' }],
  ['ops_license', { notes: 'renewed' }],
  ['operating_unit_members', { leafUnitSlugs: [], locationSlugs: [] }],
] as const

describe('update slug rule', () => {
  it.each(SLUG_UPDATES)(
    'rejects a missing slug for %s before composition',
    async (resource, data) => {
      const handle = vi.fn()
      const audit = vi.fn()
      const out = await executeUpdateIwmsRecord(ctx({ resource, data }, { handle, audit }))
      expect(out.kind).toBe('invalid')
      expect(handle).not.toHaveBeenCalled()
      expect(audit).not.toHaveBeenCalled()
    },
  )

  it('rejects any slug for org_profile and composes the profile and members routes without one', async () => {
    const handle = vi.fn()
    const audit = vi.fn()
    const rejected = await executeUpdateIwmsRecord(
      ctx({ resource: 'org_profile', slug: 'abc', data: { notes: 'kept' } }, { handle, audit }),
    )
    expect(rejected.kind).toBe('invalid')
    expect(handle).not.toHaveBeenCalled()
    expect(audit).not.toHaveBeenCalled()

    const profile = respond(200, { notes: 'kept' })
    const updated = await executeUpdateIwmsRecord(
      ctx({ resource: 'org_profile', data: { notes: 'kept' } }, { handle: profile.handle }),
    )
    expect(updated).toMatchObject({ kind: 'result', isError: false })
    expect(profile.requests[0]).toMatchObject({
      method: 'PATCH',
      url: expect.stringContaining('/api/org-profile'),
    })
    expect(profile.requests[0]?.url).not.toContain('/api/org-profile/')

    const members = respond(200, { memberLeafUnits: [], memberLocations: [] })
    const replaced = await executeUpdateIwmsRecord(
      ctx(
        {
          resource: 'operating_unit_members',
          slug: 'unit1',
          data: { leafUnitSlugs: ['leaf1'], locationSlugs: [] },
        },
        { handle: members.handle },
      ),
    )
    expect(replaced).toMatchObject({ kind: 'result', isError: false })
    expect(members.requests[0]).toMatchObject({
      method: 'PUT',
      url: expect.stringContaining('/api/operating-units/unit1/members'),
      body: '{"leafUnitSlugs":["leaf1"],"locationSlugs":[]}',
    })
  })
})

const CATALOG_WRITES = [
  ['location_tag', { name: 'North' }, { name: 'South' }],
  ['location', { name: 'North', type: 'physical' }, { name: 'South' }],
  ['operating_unit', { name: 'North' }, { name: 'South' }],
  ['contact', { firstName: 'Ada', lastName: 'Lovelace' }, { firstName: 'Ada' }],
  ['vendor', { name: 'North' }, { name: 'South' }],
  ['equipment', { category: 'audiology', equipmentType: 'audiometer' }, { notes: 'spare' }],
  [
    'vendor_contract',
    { scope: 'network', vendorSlug: 'vend01', contractType: 'hvac' },
    { notes: 'renewed' },
  ],
  [
    'ops_license',
    { scope: 'practice', licenseType: 'occupancy', licenseNumber: 'OCC-001' },
    { notes: 'renewed' },
  ],
] as const

describe('create_iwms_record type keys', () => {
  it('accepts payer_agreement and refuses an unknown or code-like contract type', async () => {
    const accepted = respond(201, { slug: 'c1', contractType: 'payer_agreement' })
    const created = await executeCreateIwmsRecord(
      ctx(
        {
          resource: 'vendor_contract',
          data: { scope: 'practice', vendorSlug: 'vend01', contractType: 'payer_agreement' },
        },
        { handle: accepted.handle },
      ),
    )
    expect(created).toMatchObject({ kind: 'result', isError: false })
    expect(accepted.requests[0]?.body).toContain('"contractType":"payer_agreement"')

    const handle = vi.fn()
    for (const contractType of ['not_a_type', 'consumer_credit', '12', '19', '20']) {
      const rejected = await executeCreateIwmsRecord(
        ctx(
          {
            resource: 'vendor_contract',
            data: { scope: 'practice', vendorSlug: 'vend01', contractType },
          },
          { handle },
        ),
      )
      expect(rejected.kind, contractType).toBe('invalid')
    }
    const crossField = await executeCreateIwmsRecord(
      ctx(
        {
          resource: 'vendor_contract',
          data: {
            scope: 'practice',
            vendorSlug: 'vend01',
            contractType: 'insurance',
            insuranceType: 'debt_financing',
          },
        },
        { handle },
      ),
    )
    expect(crossField.kind).toBe('invalid')
    const license = await executeCreateIwmsRecord(
      ctx(
        {
          resource: 'ops_license',
          data: { scope: 'practice', licenseType: 'oem_supply', licenseNumber: 'X' },
        },
        { handle },
      ),
    )
    expect(license.kind).toBe('invalid')
    expect(handle).not.toHaveBeenCalled()
  })
})

describe('composed writes stay on the home org', () => {
  it.each(CATALOG_WRITES)('creates %s without X-Org-Context', async (resource, data) => {
    const seen: Array<string | string[] | undefined> = []
    const handle = (req: IncomingMessage, res: ServerResponse) => {
      seen.push(req.headers['x-org-context'])
      res.statusCode = 201
      res.end('{}')
    }
    const out = await executeCreateIwmsRecord(ctx({ resource, data }, { handle }))
    expect(out).toMatchObject({ kind: 'result', isError: false })
    expect(seen).toEqual([undefined])
  })

  it.each(CATALOG_WRITES)('updates %s without X-Org-Context', async (resource, _create, data) => {
    const seen: Array<string | string[] | undefined> = []
    const handle = (req: IncomingMessage, res: ServerResponse) => {
      seen.push(req.headers['x-org-context'])
      res.statusCode = 200
      res.end('{}')
    }
    const out = await executeUpdateIwmsRecord(ctx({ resource, slug: 'rec1', data }, { handle }))
    expect(out).toMatchObject({ kind: 'result', isError: false })
    expect(seen).toEqual([undefined])
  })

  it('updates document metadata without X-Org-Context and rejects host or file fields', async () => {
    const seen: Array<{ url?: string; org?: unknown; body?: string }> = []
    const handle = (req: IncomingMessage, res: ServerResponse) => {
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        seen.push({
          url: req.url,
          org: req.headers['x-org-context'],
          body: Buffer.concat(chunks).toString('utf8'),
        })
        res.statusCode = 200
        res.end('{}')
      })
    }
    const rejected = await executeUpdateIwmsRecord(
      ctx(
        {
          resource: 'document',
          slug: 'doc1',
          data: { title: 'Lease', hostType: 'location', fileName: 'a.pdf' },
        },
        { handle },
      ),
    )
    expect(rejected).toMatchObject({ kind: 'invalid' })
    expect(seen).toEqual([])
    const out = await executeUpdateIwmsRecord(
      ctx(
        {
          resource: 'document',
          slug: 'doc1',
          data: { documentType: 'contract', title: 'Lease', notes: 'superseded' },
        },
        { handle },
      ),
    )
    expect(out).toMatchObject({ kind: 'result', isError: false })
    expect(seen).toEqual([
      {
        url: '/api/documents/doc1',
        org: undefined,
        body: '{"documentType":"contract","title":"Lease","notes":"superseded"}',
      },
    ])
  })

  it('updates org_profile and operating_unit_members without X-Org-Context', async () => {
    const seen: Array<string | string[] | undefined> = []
    const handle = (req: IncomingMessage, res: ServerResponse) => {
      seen.push(req.headers['x-org-context'])
      res.statusCode = 200
      res.end('{}')
    }
    const profile = await executeUpdateIwmsRecord(
      ctx({ resource: 'org_profile', data: { notes: 'kept' } }, { handle }),
    )
    const members = await executeUpdateIwmsRecord(
      ctx(
        {
          resource: 'operating_unit_members',
          slug: 'unit1',
          data: { leafUnitSlugs: [], locationSlugs: [] },
        },
        { handle },
      ),
    )
    expect(profile).toMatchObject({ kind: 'result', isError: false })
    expect(members).toMatchObject({ kind: 'result', isError: false })
    expect(seen).toEqual([undefined, undefined])
  })
})
