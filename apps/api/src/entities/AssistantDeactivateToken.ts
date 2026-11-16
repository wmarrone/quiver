import { Column, Entity, Index, PrimaryColumn } from 'typeorm'

/**
 * One server-issued deactivation confirmation. Claimed once, then refused.
 * Rows past `expiresAt` are deleted on that user's next issue.
 */
@Entity('assistant_deactivate_token')
@Index('IX_assistant_deactivate_token_user_created', ['userId', 'createdAt'])
export class AssistantDeactivateToken {
  @PrimaryColumn({ type: 'char', length: 64 })
  token!: string

  @Column({ type: 'int', name: 'user_id' })
  userId!: number

  @Column({ type: 'int', name: 'grant_id' })
  grantId!: number

  @Column({ type: 'varchar', length: 32 })
  resource!: string

  @Column({ type: 'varchar', length: 24 })
  slug!: string

  /** GET body `updatedAt` (`Date.toISOString()`), compared on claim. */
  @Column({ type: 'varchar', length: 32, name: 'record_updated_at' })
  recordUpdatedAt!: string

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'claimed_at', nullable: true })
  claimedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date
}
