import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import { generateSlug } from '@quiver/types'
import { Org } from './Org'
import { CdrIngestionRun } from './CdrIngestionRun'

@Entity('org_ehr_connection')
export class OrgEhrConnection {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', unique: true, name: 'org_id' })
  orgId!: number

  /** `v1:` KMS ciphertext of the EHR API bearer token (ADR-0005). Write-only: no reveal endpoint. */
  @Column({ type: 'text', name: 'bearer_token_ciphertext' })
  bearerTokenCiphertext!: string

  /** First 4 + ellipsis + last 4 chars; safe to display in UI. */
  @Column({ type: 'varchar', length: 16, name: 'bearer_token_preview' })
  bearerTokenPreview!: string

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'bearer_token_rotated_at' })
  bearerTokenRotatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'last_test_at' })
  lastTestAt!: Date | null

  @Column({ type: 'varchar', length: 16, nullable: true, name: 'last_test_status' })
  lastTestStatus!: string | null

  @Column({ type: 'text', nullable: true, name: 'last_test_error' })
  lastTestError!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'last_sync_at' })
  lastSyncAt!: Date | null

  @Column({ type: 'bigint', nullable: true, name: 'last_sync_run_id' })
  lastSyncRunId!: string | null

  @Column({ type: 'varchar', length: 16, nullable: true, name: 'last_sync_status' })
  lastSyncStatus!: string | null

  @Column({ type: 'json', nullable: true, name: 'harvest_state' })
  harvestState!: Record<string, unknown> | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @OneToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => CdrIngestionRun, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'last_sync_run_id' })
  lastSyncRun!: CdrIngestionRun | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
