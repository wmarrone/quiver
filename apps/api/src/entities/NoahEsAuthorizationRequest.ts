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
 * One App Connection post for a practice. Update request supersedes the previous row.
 * `tokenState` is the request state after HIMSA accepts the post.
 * Null means the row exists so a retry can reuse the idempotency key.
 * There is no approval-link token.
 * Source `care_signup` is a legal column value; this increment inserts `quiver_operator` only.
 */
@Entity('noah_es_authorization_request')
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

  @Column({ type: 'varchar', length: 32, name: 'token_state', nullable: true })
  tokenState!: NoahEsTokenState | null

  /** Reused as X-Idempotent-ID. Connection slug, tenant, and a hash of the catalog. At least 30 characters. */
  @Column({ type: 'varchar', length: 128, nullable: true, name: 'idempotency_key' })
  idempotencyKey!: string | null

  /** Stored only after an AppPortalUrl allowlist pass. Re-checked before it is returned. */
  @Column({ type: 'varchar', length: 2048, nullable: true, name: 'app_portal_url' })
  appPortalUrl!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'superseded_at' })
  supersededAt!: Date | null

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
