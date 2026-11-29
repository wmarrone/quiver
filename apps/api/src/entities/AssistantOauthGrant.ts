import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm'

export type AssistantOauthGrantStatus = 'active' | 'revoked'
export type AssistantOauthGrantScopeLevel = 'read' | 'read_write'

/**
 * One assistant OAuth grant per user and Cognito client. Never hard-deleted.
 * `status` is the only lifecycle column.
 */
@Entity('assistant_oauth_grant')
@Unique('UQ_assistant_oauth_grant_user_client', ['userId', 'oauthClientId'])
@Index('UQ_assistant_oauth_grant_slug', ['slug'], { unique: true })
export class AssistantOauthGrant {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'char', length: 24 })
  slug!: string

  @Column({ type: 'int', name: 'user_id' })
  userId!: number

  @Column({ type: 'varchar', length: 128, name: 'oauth_client_id' })
  oauthClientId!: string

  @Column({ type: 'varchar', length: 255, name: 'cognito_username' })
  cognitoUsername!: string

  @Column({ type: 'varchar', length: 16 })
  status!: AssistantOauthGrantStatus

  /** Consent level. A reconnect without the write tick stores `read`. */
  @Column({ type: 'varchar', length: 16, name: 'scope_level', default: 'read' })
  scopeLevel!: AssistantOauthGrantScopeLevel

  /** Closed connector kind recorded at Approve from the transaction's redirect URI. */
  @Column({ type: 'varchar', length: 16, name: 'connector_kind', nullable: true })
  connectorKind!: 'claude' | 'grok_bot' | 'other' | null

  @Column({ type: 'int', default: 1 })
  generation!: number

  @Column({ type: 'varchar', length: 128, name: 'cognito_origin_jti', nullable: true })
  cognitoOriginJti!: string | null

  @Column({ type: 'text', name: 'cognito_refresh_ciphertext', nullable: true })
  cognitoRefreshCiphertext!: string | null

  @Column({ type: 'char', length: 64, name: 'connector_refresh_hash', nullable: true })
  connectorRefreshHash!: string | null

  @Column({ type: 'char', length: 64, name: 'previous_connector_refresh_hash', nullable: true })
  previousConnectorRefreshHash!: string | null

  @Column({ type: 'int', name: 'refresh_generation', default: 0 })
  refreshGeneration!: number

  @Column({ type: 'datetime', precision: 3, name: 'connector_refresh_expires_at', nullable: true })
  connectorRefreshExpiresAt!: Date | null

  @Column({
    type: 'datetime',
    precision: 3,
    name: 'connector_refresh_idle_expires_at',
    nullable: true,
  })
  connectorRefreshIdleExpiresAt!: Date | null

  @Column({ type: 'datetime', precision: 3, name: 'connected_at' })
  connectedAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'revoked_at', nullable: true })
  revokedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date
}
