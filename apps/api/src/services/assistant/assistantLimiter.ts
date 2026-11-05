import type { DataSource } from 'typeorm'
import type { Options } from 'express-rate-limit'
import { authInitiateRateLimitMax } from '../../middleware/authRateLimit'
import { TypeOrmRateLimitStore } from '../rateLimit/TypeOrmRateLimitStore'

export const ASSISTANT_AUTHORIZE_PER_MINUTE = 10
export const ASSISTANT_TOKEN_PER_MINUTE = 20
export const ASSISTANT_REVOKE_PER_MINUTE = 20
export const ASSISTANT_READ_PER_MINUTE = 120
/** Code ceiling for the MCP call path and the per-minute write bucket. */
export const ASSISTANT_CALL_CEILING = 300
export const ASSISTANT_MCP_IP_PER_MINUTE = ASSISTANT_CALL_CEILING
export const ASSISTANT_MCP_USER_PER_MINUTE = ASSISTANT_CALL_CEILING
export const ASSISTANT_WRITE_DAY_WINDOW_MS = 86_400_000
export const ASSISTANT_DEACTIVATE_HOUR_WINDOW_MS = 3_600_000
export const ASSISTANT_DEACTIVATE_HOUR_CEILING = 60

export function assistantLimit(productionMax: number): number {
  return authInitiateRateLimitMax(productionMax)
}

/**
 * 0 means no limit. A positive integer is that limit, clamped to `ceiling`
 * when one is given. Anything else refuses the call, including the first hit.
 */
export function assistantLimitMax(raw: number | 'invalid', ceiling: number | null): number {
  if (raw === 'invalid' || typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) return -1
  if (raw === 0) return 0
  if (ceiling != null && raw > ceiling) return ceiling
  return raw
}

export interface AssistantLimiter {
  /**
   * True when this hit is inside the ceiling. A max of 0 skips the count.
   * `windowMs` selects the window. The default is one minute.
   */
  allow(bucket: string, max: number, windowMs?: number): Promise<boolean>
}

function openWindow(windowMs: number | undefined): number {
  return windowMs != null && Number.isInteger(windowMs) && windowMs > 0 ? windowMs : 60_000
}

export class MemoryAssistantLimiter implements AssistantLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>()

  constructor(private readonly now: () => number = () => Date.now()) {}

  async allow(bucket: string, max: number, windowMs?: number): Promise<boolean> {
    if (max === 0) return true
    if (!Number.isInteger(max) || max < 0) return false
    const window = openWindow(windowMs)
    const key = `${window}:${bucket}`
    const now = this.now()
    const row = this.hits.get(key)
    if (row == null || row.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + window })
      return 1 <= max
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
  private readonly stores = new Map<number, TypeOrmRateLimitStore>()

  constructor(private readonly dataSource: DataSource) {}

  async allow(bucket: string, max: number, windowMs?: number): Promise<boolean> {
    if (max === 0) return true
    if (!Number.isInteger(max) || max < 0) return false
    const window = openWindow(windowMs)
    const result = await this.storeFor(window).increment(`asst:${bucket}`)
    return result.totalHits <= max
  }

  private storeFor(windowMs: number): TypeOrmRateLimitStore {
    const existing = this.stores.get(windowMs)
    if (existing != null) return existing
    const store = new TypeOrmRateLimitStore(this.dataSource)
    store.init({ windowMs } as Options)
    this.stores.set(windowMs, store)
    return store
  }
}
