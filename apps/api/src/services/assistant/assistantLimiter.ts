import type { DataSource } from 'typeorm'
import type { Options } from 'express-rate-limit'
import { authInitiateRateLimitMax } from '../../middleware/authRateLimit'
import { TypeOrmRateLimitStore } from '../rateLimit/TypeOrmRateLimitStore'

export const ASSISTANT_AUTHORIZE_PER_MINUTE = 10
export const ASSISTANT_TOKEN_PER_MINUTE = 20
export const ASSISTANT_REVOKE_PER_MINUTE = 20
export const ASSISTANT_READ_PER_MINUTE = 120
export const ASSISTANT_MCP_IP_PER_MINUTE = 120
export const ASSISTANT_MCP_USER_PER_MINUTE = 60

export function assistantLimit(productionMax: number): number {
  return authInitiateRateLimitMax(productionMax)
}

export interface AssistantLimiter {
  /** True when this hit is still inside the per-minute ceiling. */
  allow(bucket: string, max: number): Promise<boolean>
}

export class MemoryAssistantLimiter implements AssistantLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>()

  constructor(private readonly now: () => number = () => Date.now()) {}

  async allow(bucket: string, max: number): Promise<boolean> {
    const now = this.now()
    const row = this.hits.get(bucket)
    if (row == null || row.resetAt <= now) {
      this.hits.set(bucket, { count: 1, resetAt: now + 60_000 })
      return true
    }
    row.count += 1
    return row.count <= max
  }
}

/**
 * Shared MySQL window so ECS tasks count the same buckets.
 * Uses {@link TypeOrmRateLimitStore} so the UTC comparison stays in one place.
 */
export class TypeOrmAssistantLimiter implements AssistantLimiter {
  private readonly store: TypeOrmRateLimitStore

  constructor(dataSource: DataSource) {
    this.store = new TypeOrmRateLimitStore(dataSource)
    this.store.init({ windowMs: 60_000 } as Options)
  }

  async allow(bucket: string, max: number): Promise<boolean> {
    const result = await this.store.increment(`asst:${bucket}`)
    return result.totalHits <= max
  }
}
