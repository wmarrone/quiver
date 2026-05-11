import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm'

/**
 * Short-lived Cognito `Session` for email OTP custom auth (BFF pattern).
 * Rows are deleted on successful verify or expiry cleanup.
 */
@Entity('auth_otp_attempt')
@Index('IX_auth_otp_attempt_expires', ['expiresAt'])
export class AuthOtpAttempt {
  @PrimaryColumn({ type: 'char', length: 36 })
  id!: string

  @Column({ type: 'varchar', length: 255 })
  email!: string

  @Column({ type: 'text', name: 'cognito_session' })
  cognitoSession!: string

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date
}
