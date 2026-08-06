import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TypeOrmRateLimitStore } from '../../../services/rateLimit/TypeOrmRateLimitStore'
import { RateLimitHit } from '../../../entities/RateLimitHit'
import type { DataSource, EntityTarget } from 'typeorm'

describe('TypeOrmRateLimitStore', () => {
  let store: TypeOrmRateLimitStore
  let rows: Map<string, { limitKey: string; hits: number; expiresAt: Date }>
  let lastQuery: { sql: string; params: unknown[] } | null

  beforeEach(() => {
    rows = new Map()
    lastQuery = null
    const ds = {
      query: vi.fn(async (sql: string, params: unknown[]) => {
        lastQuery = { sql, params }
        if (sql.includes('INSERT INTO')) {
          const key = String(params[0])
          const expiresAt = params[1] as Date
          const existing = rows.get(key)
          if (existing == null || existing.expiresAt <= new Date()) {
            rows.set(key, { limitKey: key, hits: 1, expiresAt })
          } else {
            rows.set(key, {
              limitKey: key,
              hits: existing.hits + 1,
              expiresAt: existing.expiresAt,
            })
          }
        }
      }),
      getRepository: (entity: EntityTarget<object>) => {
        if (entity !== RateLimitHit) throw new Error('unexpected entity')
        return {
          findOne: async ({ where }: { where: { limitKey: string } }) =>
            rows.get(where.limitKey) ?? null,
          delete: async ({ limitKey }: { limitKey: string }) => {
            rows.delete(limitKey)
          },
        }
      },
    } as unknown as DataSource
    store = new TypeOrmRateLimitStore(ds)
    store.init({ windowMs: 60_000 } as never)
  })

  it('increments and returns totalHits', async () => {
    const a = await store.increment('ip:1')
    expect(a.totalHits).toBe(1)
    const b = await store.increment('ip:1')
    expect(b.totalHits).toBe(2)
    expect(lastQuery?.sql).toContain('ON DUPLICATE KEY UPDATE')
  })

  it('resets a key', async () => {
    await store.increment('ip:2')
    await store.resetKey('ip:2')
    expect(await store.get('ip:2')).toBeUndefined()
  })
})
