import type { DataSource } from 'typeorm'
import type { ClientRateLimitInfo, IncrementResponse, Options, Store } from 'express-rate-limit'
import { RateLimitHit } from '../../entities/RateLimitHit'

/**
 * MySQL-backed express-rate-limit Store so limits share state across ECS tasks.
 * Each rate-limit middleware instance should construct its own store (express-rate-limit
 * rejects sharing one Store instance across multiple limiters).
 */
export class TypeOrmRateLimitStore implements Store {
  private windowMs = 60_000
  private cleanupCounter = 0

  constructor(private readonly dataSource: DataSource) {}

  init(options: Options): void {
    this.windowMs = options.windowMs
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const row = await this.dataSource.getRepository(RateLimitHit).findOne({
      where: { limitKey: key },
    })
    if (row == null || row.expiresAt <= new Date()) {
      return undefined
    }
    return { totalHits: row.hits, resetTime: row.expiresAt }
  }

  async increment(key: string): Promise<IncrementResponse> {
    await this.maybeCleanup()
    const now = Date.now()
    const expiresAt = new Date(now + this.windowMs)
    // Atomic upsert: reset hit count when the previous window has expired.
    await this.dataSource.query(
      `INSERT INTO \`rate_limit_hit\` (\`limit_key\`, \`hits\`, \`expires_at\`)
       VALUES (?, 1, ?)
       ON DUPLICATE KEY UPDATE
         \`hits\` = IF(\`expires_at\` <= UTC_TIMESTAMP(3), 1, \`hits\` + 1),
         \`expires_at\` = IF(\`expires_at\` <= UTC_TIMESTAMP(3), VALUES(\`expires_at\`), \`expires_at\`)`,
      [key, expiresAt],
    )
    const row = await this.dataSource.getRepository(RateLimitHit).findOne({
      where: { limitKey: key },
    })
    if (row == null) {
      return { totalHits: 1, resetTime: expiresAt }
    }
    return { totalHits: row.hits, resetTime: row.expiresAt }
  }

  async decrement(key: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE \`rate_limit_hit\`
       SET \`hits\` = GREATEST(\`hits\` - 1, 0)
       WHERE \`limit_key\` = ? AND \`expires_at\` > UTC_TIMESTAMP(3)`,
      [key],
    )
  }

  async resetKey(key: string): Promise<void> {
    await this.dataSource.getRepository(RateLimitHit).delete({ limitKey: key })
  }

  private async maybeCleanup(): Promise<void> {
    this.cleanupCounter += 1
    if (this.cleanupCounter % 50 !== 0) return
    await this.dataSource.query(
      `DELETE FROM \`rate_limit_hit\` WHERE \`expires_at\` < UTC_TIMESTAMP(3) LIMIT 200`,
    )
  }
}
