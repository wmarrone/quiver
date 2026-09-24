import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm'

/** Short-lived email OTP for a marketing CSV guest grant. Not a workflow attempt. */
@Entity('marketing_guest_otp_attempt')
@Index('IX_mgoa_expires', ['expiresAt'])
@Index('IX_mgoa_grant', ['grantId'])
export class MarketingGuestOtpAttempt {
  @PrimaryColumn({ type: 'char', length: 36 })
  id!: string

  @Column({ type: 'int', name: 'grant_id' })
  grantId!: number

  /** SHA-256 hex of the OTP code. */
  @Column({ type: 'char', length: 64, name: 'secret_hash' })
  secretHash!: string

  @Column({ type: 'int', name: 'attempt_count', default: 0 })
  attemptCount!: number

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date
}
