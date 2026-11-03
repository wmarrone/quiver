import { describe, expect, it } from 'vitest'
import { PROBLEM_TYPES } from '../../../middleware/problemJson'
import {
  IDEMPOTENCY_WINDOW_MS,
  MemoryWriteIdempotency,
  decideIdempotencyRow,
  hashIdempotencyData,
} from '../assistantWriteIdempotency'

describe('assistant write idempotency', () => {
  it('replays the same data, refuses a mismatch, and drops rows older than 10 minutes', async () => {
    let now = new Date('2026-11-03T12:00:00.000Z')
    const store = new MemoryWriteIdempotency(() => now)
    const data = { name: 'North' }
    const hash = hashIdempotencyData(data)
    const first = await store.claim({
      userId: 7,
      key: 'abc',
      resource: 'location_tag',
      dataHash: hash,
    })
    expect(first.kind).toBe('claimed')
    const again = await store.claim({
      userId: 7,
      key: 'abc',
      resource: 'location_tag',
      dataHash: hash,
    })
    expect(again).toMatchObject({
      kind: 'refused',
      result: {
        isError: true,
        body: { status: 409, problem: { type: PROBLEM_TYPES.idempotencyInProgress, status: 409 } },
      },
    })
    const stored = { body: { body: { slug: 'tag1', name: 'North' } }, isError: false }
    await store.store({ userId: 7, key: 'abc', result: stored })
    const replay = await store.claim({
      userId: 7,
      key: 'abc',
      resource: 'location_tag',
      dataHash: hash,
    })
    expect(replay).toEqual({ kind: 'replay', result: stored })
    const mismatch = await store.claim({
      userId: 7,
      key: 'abc',
      resource: 'location_tag',
      dataHash: hashIdempotencyData({ name: 'South' }),
    })
    expect(mismatch).toMatchObject({
      kind: 'refused',
      result: {
        body: { status: 422, problem: { type: PROBLEM_TYPES.idempotencyMismatch, status: 422 } },
      },
    })
    now = new Date(now.getTime() + IDEMPOTENCY_WINDOW_MS + 1)
    const reused = await store.claim({
      userId: 7,
      key: 'abc',
      resource: 'location_tag',
      dataHash: hashIdempotencyData({ name: 'East' }),
    })
    expect(reused.kind).toBe('claimed')
  })

  it('decides an in-progress row and a finished mismatch without composing', () => {
    const row = {
      resource: 'location_tag',
      dataHash: 'a',
      resultJson: null,
      createdAt: new Date(),
    }
    expect(decideIdempotencyRow(row, 'location_tag', 'a').kind).toBe('refused')
    expect(
      decideIdempotencyRow({ ...row, resultJson: '{"body":{},"isError":false}' }, 'vendor', 'a')
        .kind,
    ).toBe('refused')
  })
})
