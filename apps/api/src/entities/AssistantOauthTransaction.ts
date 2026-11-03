import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'

export type AssistantOauthTransactionKind = 'settings' | 'connector'

/**
 * Ephemeral assistant OAuth transaction. Expired rows are hard-deleted on insert,
 * the same class of exception as `auth_otp_attempt` (identity §2.8).
 */
@Entity('assistant_oauth_transaction')
@Index('UQ_assistant_oauth_transaction_slug', ['slug'], { unique: true })
@Index('IX_assistant_oauth_transaction_expires', ['expiresAt'])
export class AssistantOauthTransaction {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'char', length: 24 })
  slug!: string

  @Column({ type: 'varchar', length: 16 })
  kind!: AssistantOauthTransactionKind

  @Column({ type: 'int', name: 'user_id', nullable: true })
  userId!: number | null

  @Column({ type: 'varchar', length: 512, name: 'connector_redirect_uri', nullable: true })
  connectorRedirectUri!: string | null

  @Column({ type: 'varchar', length: 512, name: 'connector_state', nullable: true })
  connectorState!: string | null

  @Column({ type: 'varchar', length: 128, name: 'connector_code_challenge', nullable: true })
  connectorCodeChallenge!: string | null

  @Column({ type: 'text', name: 'cognito_pkce_verifier_ciphertext', nullable: true })
  cognitoPkceVerifierCiphertext!: string | null

  @Column({ type: 'text', name: 'cognito_refresh_ciphertext', nullable: true })
  cognitoRefreshCiphertext!: string | null

  @Column({ type: 'varchar', length: 255, name: 'cognito_username', nullable: true })
  cognitoUsername!: string | null

  @Column({ type: 'varchar', length: 128, name: 'cognito_origin_jti', nullable: true })
  cognitoOriginJti!: string | null

  @Column({ type: 'char', length: 64, name: 'cognito_state_hash' })
  cognitoStateHash!: string

  @Column({ type: 'char', length: 64, name: 'nonce_hash' })
  nonceHash!: string

  @Column({ type: 'char', length: 64, name: 'csrf_token_hash' })
  csrfTokenHash!: string

  @Column({ type: 'char', length: 64, name: 'authorization_code_hash', nullable: true })
  authorizationCodeHash!: string | null

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'code_expires_at', nullable: true })
  codeExpiresAt!: Date | null

  @Column({ type: 'datetime', precision: 3, name: 'consumed_at', nullable: true })
  consumedAt!: Date | null

  /** The connector's authorize request was the read-and-write scope set. */
  @Column({ type: 'boolean', name: 'connector_requested_write', default: false })
  connectorRequestedWrite!: boolean

  /** The Cognito access token verified at callback carried the write scope. */
  @Column({ type: 'boolean', name: 'token_has_write', default: false })
  tokenHasWrite!: boolean

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date
}
