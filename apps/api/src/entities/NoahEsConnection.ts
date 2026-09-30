import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import {
  generateSlug,
  type NoahEsLastFailure,
  type NoahEsOperatorStatus,
  type NoahEsReadProbe,
} from '@quiver/types'
import { Org } from './Org'

/**
 * One NOAH ES connection per practice. Not an OrgEhrConnection (Suno static bearer).
 * `operatorStatus` is written only by `applyNoahEsTransition`.
 */
@Entity('noah_es_connection')
export class NoahEsConnection {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id', unique: true })
  orgId!: number

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'tenant_id' })
  tenantId!: string | null

  /**
   * Tenant GUID claimed for the in-flight or accepted AppConnection.
   * Cleared when HIMSA rejects the tenant so the operator can correct it.
   */
  @Column({ type: 'varchar', length: 36, nullable: true, name: 'claimed_tenant_id' })
  claimedTenantId!: string | null

  @Column({ type: 'varchar', length: 2048, nullable: true, name: 'api_base_url' })
  apiBaseUrl!: string | null

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'app_connection_id' })
  appConnectionId!: string | null

  /**
   * `v1:` KMS ciphertext of the latest GetCurrentDataAccess JSON.
   * Purpose `noah_es_connection.grant_snapshot`. Never selected into a public response.
   */
  @Column({ type: 'text', nullable: true, name: 'grant_snapshot_ciphertext' })
  grantSnapshotCiphertext!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'grant_snapshot_fetched_at' })
  grantSnapshotFetchedAt!: Date | null

  @Column({ type: 'varchar', length: 32, name: 'operator_status' })
  operatorStatus!: NoahEsOperatorStatus

  /** `client_credentials_rejected` or null. Not an operator status. */
  @Column({ type: 'varchar', length: 64, nullable: true, name: 'last_failure_code' })
  lastFailureCode!: NoahEsLastFailure | null

  /**
   * Last patient-list and chart check. No patient id or clinical fields.
   * Cleared when the practice is no longer connected.
   */
  @Column({ type: 'json', nullable: true, name: 'read_probe_json' })
  readProbeJson!: NoahEsReadProbe | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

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
