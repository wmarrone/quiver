import { describe, expect, it, vi } from 'vitest'
import { MemoryWriteIdempotency } from '../../services/assistant/assistantWriteIdempotency'
import { executeCreateIwmsRecord } from '../createIwmsRecordTool'
import { executeUpdateIwmsRecord } from '../updateIwmsRecordTool'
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

describe('IWMS write tools', () => {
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
})
