import type { DataSource } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { PROBLEM_TYPES } from '../../../middleware/problemJson'
import {
  IDEMPOTENCY_IN_PROGRESS,
  IDEMPOTENCY_WINDOW_MS,
  MemoryWriteIdempotency,
  TypeOrmWriteIdempotency,
  decideIdempotencyRow,
  hashIdempotencyData,
} from '../assistantWriteIdempotency'

const DUPLICATE = Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' })

/** Scripted manager: each INSERT and SELECT takes the next scripted answer. */
function scriptedStore(script: { inserts: Array<'ok' | 'dup' | Error>; selects: unknown[][] }) {
  const calls: string[] = []
  const manager = {
    async query(sql: string) {
      const verb = sql.trim().split(/\s+/)[0]!
      calls.push(verb)
      if (verb === 'INSERT') {
        const next = script.inserts.shift()
        if (next === 'dup') throw DUPLICATE
        if (next instanceof Error) throw next
        return undefined
      }
      if (verb === 'SELECT') return script.selects.shift() ?? []
      return undefined
    },
  }
  const dataSource = {
    transaction: async (run: (m: typeof manager) => Promise<unknown>) => run(manager),
  } as unknown as DataSource
  return { store: new TypeOrmWriteIdempotency(dataSource), calls }
}

const claimInput = { userId: 7, key: 'abc', resource: 'location_tag', dataHash: 'h' }

describe('TypeOrmWriteIdempotency claim race', () => {
  it('retries the insert once when the duplicate row is gone, then returns in progress', async () => {
    const { store, calls } = scriptedStore({ inserts: ['dup', 'dup'], selects: [[], []] })
    await expect(store.claim(claimInput)).resolves.toEqual({
      kind: 'refused',
      result: IDEMPOTENCY_IN_PROGRESS,
    })
    expect(calls).toEqual(['DELETE', 'INSERT', 'SELECT', 'INSERT', 'SELECT'])
  })

  it('claims on the retry when the vanished row frees the key', async () => {
    const { store, calls } = scriptedStore({ inserts: ['dup', 'ok'], selects: [[]] })
    await expect(store.claim(claimInput)).resolves.toEqual({ kind: 'claimed' })
    expect(calls).toEqual(['DELETE', 'INSERT', 'SELECT', 'INSERT'])
  })

  it('decides from the row found after a duplicate, and rethrows any other insert error', async () => {
    const row = { resource: 'location_tag', dataHash: 'h', resultJson: null, createdAt: new Date() }
    const { store } = scriptedStore({ inserts: ['dup'], selects: [[row]] })
    await expect(store.claim(claimInput)).resolves.toEqual({
      kind: 'refused',
      result: IDEMPOTENCY_IN_PROGRESS,
    })
    const broken = scriptedStore({ inserts: [new Error('down')], selects: [] })
    await expect(broken.store.claim(claimInput)).rejects.toThrow('down')
  })
})

describe('assistant write idempotency', () => {
  it('replays the same data, refuses a mismatch, and drops rows older than 10 minutes', async () => {
    let now = new Date('2026-11-03T12:00:00.000Z')
    const store = new MemoryWriteIdempotency(() => now)
    const data = { name: 'North' }
    const binding = {
      actingOrgId: 3,
      userId: 7,
      grantId: 1,
      resource: 'location_tag',
    }
    const hash = hashIdempotencyData(data, binding)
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
      dataHash: hashIdempotencyData({ name: 'South' }, binding),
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
      dataHash: hashIdempotencyData({ name: 'East' }, binding),
    })
    expect(reused.kind).toBe('claimed')
  })

  it('binds the acting org into the hash, so another org mismatches after finish and stays in progress before it', async () => {
    const store = new MemoryWriteIdempotency()
    const data = { name: 'North' }
    const shared = { userId: 7, grantId: 1, resource: 'location_tag' }
    const home = hashIdempotencyData(data, { ...shared, actingOrgId: 3 })
    const other = hashIdempotencyData(data, { ...shared, actingOrgId: 9 })
    expect(home).not.toBe(other)
    // Naming the default org and omitting orgSlug both bind this same id.
    expect(hashIdempotencyData(data, { ...shared, actingOrgId: 3 })).toBe(home)

    const claim = { userId: 7, key: 'orgbind', resource: 'location_tag' }
    expect((await store.claim({ ...claim, dataHash: home })).kind).toBe('claimed')
    const inflight = await store.claim({ ...claim, dataHash: other })
    expect(inflight).toMatchObject({
      kind: 'refused',
      result: { body: { status: 409, problem: { type: PROBLEM_TYPES.idempotencyInProgress } } },
    })
    await store.store({
      userId: 7,
      key: 'orgbind',
      result: { body: { slug: 'tag1' }, isError: false },
    })
    const mismatch = await store.claim({ ...claim, dataHash: other })
    expect(mismatch).toMatchObject({
      kind: 'refused',
      result: { body: { status: 422, problem: { type: PROBLEM_TYPES.idempotencyMismatch } } },
    })
    const replay = await store.claim({ ...claim, dataHash: home })
    expect(replay).toMatchObject({ kind: 'replay', result: { body: { slug: 'tag1' } } })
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
