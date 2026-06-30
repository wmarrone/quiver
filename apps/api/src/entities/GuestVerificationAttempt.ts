import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm'
import type { GuestVerificationMode } from '@quiver/types'

/**
 * Short-lived guest email OTP / knowledge-factor attempt rows.
 * Deleted on successful verify or expiry cleanup.
 */
@Entity('guest_verification_attempt')
@Index('IX_guest_verification_attempt_expires', ['expiresAt'])
@Index('IX_guest_verification_attempt_grant', ['grantId'])
export class GuestVerificationAttempt {
  @PrimaryColumn({ type: 'char', length: 36 })
  id!: string

  @Column({ type: 'int', name: 'grant_id' })
  grantId!: number

  @Column({ type: 'int', name: 'workflow_assignment_id' })
  workflowAssignmentId!: number

  @Column({ type: 'varchar', length: 20 })
  mode!: GuestVerificationMode

  /** SHA-256 hex of OTP code or knowledge payload hash. */
  @Column({ type: 'char', length: 64, name: 'secret_hash' })
  secretHash!: string

  @Column({ type: 'int', name: 'attempt_count', default: 0 })
  attemptCount!: number

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date
}
