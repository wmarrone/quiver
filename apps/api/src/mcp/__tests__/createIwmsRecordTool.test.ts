import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it, vi } from 'vitest'
import {
  IDEMPOTENCY_IN_PROGRESS,
  MemoryWriteIdempotency,
} from '../../services/assistant/assistantWriteIdempotency'
import { CREATE_IWMS_RECORD_DESCRIPTION, executeCreateIwmsRecord } from '../createIwmsRecordTool'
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
  })

  it('rejects practiceSlug, an oversized data payload, and a read-only caller before composition', async () => {
    const handle = vi.fn()
    const denied = await executeCreateIwmsRecord(
      ctx({ resource: 'location_tag', data: { name: 'North' } }, { writeAllowed: false, handle }),
    )
    expect(denied).toMatchObject({ kind: 'result', isError: true })
    const extra = await executeCreateIwmsRecord(
      ctx({ resource: 'location_tag', data: { name: 'North' }, practiceSlug: 'other' }, { handle }),
    )
    expect(extra.kind).toBe('invalid')
    const huge = await executeCreateIwmsRecord(
      ctx({ resource: 'location_tag', data: { name: 'n'.repeat(20_000) } }, { handle }),
    )
    expect(huge).toMatchObject({ kind: 'invalid' })
    const update = await executeUpdateIwmsRecord(
      ctx(
        { resource: 'location_tag', slug: 'tag1', data: { name: 'South' }, practiceSlug: 'x' },
        { handle },
      ),
    )
    expect(update.kind).toBe('invalid')
    expect(handle).not.toHaveBeenCalled()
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
})
