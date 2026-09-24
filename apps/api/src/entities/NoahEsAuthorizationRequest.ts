import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import { generateSlug, type NoahEsSource, type NoahEsTokenState } from '@quiver/types'
import { Org } from './Org'
import { NoahEsConnection } from './NoahEsConnection'

/**
 * One approval link. At most one non-terminal row per connection, enforced in the mint transaction.
 * `tokenState` is written only by `applyNoahEsTransition`.
 * Source `care_signup` is a legal column value; this increment inserts `quiver_operator` only.
 */
@Entity('noah_es_authorization_request')
@Index('IX_noah_es_auth_req_token_hash', ['tokenHash'])
@Index('IX_noah_es_auth_req_state_hash', ['oidcStateHash'])
@Index('IX_noah_es_auth_req_connection', ['connectionId'])
export class NoahEsAuthorizationRequest {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'connection_id' })
  connectionId!: number

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 32 })
  source!: NoahEsSource

  @Column({ type: 'varchar', length: 32, name: 'token_state' })
  tokenState!: NoahEsTokenState

  /** HMAC-SHA-256(pepper, token). Nulled when the token is dead. */
  @Column({ type: 'varbinary', length: 32, nullable: true, name: 'token_hash' })
  tokenHash!: Buffer | null

  @Column({ type: 'datetime', precision: 3, name: 'token_expires_at' })
  tokenExpiresAt!: Date

  @Column({ type: 'varbinary', length: 32, nullable: true, name: 'continue_nonce_hash' })
  continueNonceHash!: Buffer | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'continue_nonce_expires_at' })
  continueNonceExpiresAt!: Date | null

  @Column({ type: 'varbinary', length: 32, nullable: true, name: 'oidc_state_hash' })
  oidcStateHash!: Buffer | null

  /** HMAC of the OIDC nonce sent on the authorize URL. Cleared after a successful check. */
  @Column({ type: 'varbinary', length: 32, nullable: true, name: 'oidc_nonce_hash' })
  oidcNonceHash!: Buffer | null

  /** Reused as X-Idempotent-ID for this request's AppConnectionRequest. */
  @Column({ type: 'varchar', length: 36, nullable: true, name: 'idempotency_key' })
  idempotencyKey!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'oidc_state_expires_at' })
  oidcStateExpiresAt!: Date | null

  /**
   * `v1:` KMS ciphertext of the PKCE verifier.
   * Purpose `noah_es_authorization_request.pkce_verifier`. Cleared after code exchange.
   */
  @Column({ type: 'text', nullable: true, name: 'pkce_verifier_ciphertext' })
  pkceVerifierCiphertext!: string | null

  /** Stored only after an AppPortalUrl allowlist pass. Re-checked on every redirect. */
  @Column({ type: 'varchar', length: 2048, nullable: true, name: 'app_portal_url' })
  appPortalUrl!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'superseded_at' })
  supersededAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'opened_at' })
  openedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'pending_himsa_at' })
  pendingHimsaAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'completed_at' })
  completedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => NoahEsConnection, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'connection_id' })
  connection!: NoahEsConnection

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
