import type { DataSource } from 'typeorm'
import { authInitiateRateLimitMax } from '../../middleware/authRateLimit'

export const ASSISTANT_AUTHORIZE_PER_MINUTE = 10
export const ASSISTANT_TOKEN_PER_MINUTE = 20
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

/** Shared MySQL window so ECS tasks count the same buckets. */
export class TypeOrmAssistantLimiter implements AssistantLimiter {
  constructor(private readonly dataSource: DataSource) {}

  async allow(bucket: string, max: number): Promise<boolean> {
    const key = `asst:${bucket}`
    const expiresAt = new Date(Date.now() + 60_000)
    await this.dataSource.query(
      `INSERT INTO \`rate_limit_hit\` (\`limit_key\`, \`hits\`, \`expires_at\`)
       VALUES (?, 1, ?)
       ON DUPLICATE KEY UPDATE
         \`hits\` = IF(\`expires_at\` <= UTC_TIMESTAMP(3), 1, \`hits\` + 1),
         \`expires_at\` = IF(\`expires_at\` <= UTC_TIMESTAMP(3), VALUES(\`expires_at\`), \`expires_at\`)`,
      [key, expiresAt],
    )
    const rows = (await this.dataSource.query(
      `SELECT \`hits\` AS hits FROM \`rate_limit_hit\` WHERE \`limit_key\` = ?`,
      [key],
    )) as Array<{ hits: number }>
    const hits = Number(rows[0]?.hits ?? 1)
    return hits <= max
  }
}
