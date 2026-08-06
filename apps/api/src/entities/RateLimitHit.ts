import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

/**
 * Shared hit counters for express-rate-limit across ECS tasks.
 * Rows expire via `expires_at` and are opportunistically deleted on increment.
 */
@Entity('rate_limit_hit')
@Index('IX_rate_limit_hit_expires', ['expiresAt'])
export class RateLimitHit {
  @PrimaryColumn({ type: 'varchar', length: 255, name: 'limit_key' })
  limitKey!: string

  @Column({ type: 'int', default: 0 })
  hits!: number

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date
}
