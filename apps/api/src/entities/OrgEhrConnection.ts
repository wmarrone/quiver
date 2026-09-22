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

  @Column({ type: 'tinyint', width: 1, name: 'auto_sync_enabled', default: 0 })
  autoSyncEnabled!: boolean

  /** Null = use platform default `suno.autoSyncIntervalMinutes`. */
  @Column({ type: 'int', nullable: true, name: 'auto_sync_interval_minutes' })
  autoSyncIntervalMinutes!: number | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'last_scheduled_success_at' })
  lastScheduledSuccessAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'last_scheduled_finished_at' })
  lastScheduledFinishedAt!: Date | null

  @Column({ type: 'int', name: 'scheduled_failure_streak', default: 0 })
  scheduledFailureStreak!: number

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'auto_sync_paused_at' })
  autoSyncPausedAt!: Date | null

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'auto_sync_pause_reason' })
  autoSyncPauseReason!: string | null

  /**
   * When set, the next scheduled harvest for this org is due now and runs as
   * a watermarked incremental. Cleared when patient, visit, or line_item
   * lands in kindsSucceeded. Day 0 skip-on-null retains the flag.
   */
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'pending_full_resync_at' })
  pendingFullResyncAt!: Date | null

  /**
   * When set, the next scheduled harvest is due now and drains practice files
   * first (CSV-first under the drain budget). Cleared only when candidates
   * are empty and errors_summary.feed_drain.skipResidual is explicitly false.
   */
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'pending_file_import_at' })
  pendingFileImportAt!: Date | null

  /**
   * Set when a harvest run finishes iterating METADATA_HARVEST_ORDER
   * (including partial). Not gated on lastSyncStatus === succeeded.
   */
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'metadata_hydrated_at' })
  metadataHydratedAt!: Date | null

  /**
   * File-level patient-csv wait. Set when a feed patient import applied ≥1
   * patient row. A header-only `ok` drop does not set it. Not “patients exist
   * in CDR.” While null, harvest skips policy / device / sale-item / NOAH.
   * Incremental patient / visit still run when their watermarks are non-null
   * (HTTP-first). Nested `?patient=` also requires this gate.
   */
  @Column({
    type: 'datetime',
    precision: 3,
    nullable: true,
    name: 'patient_csv_imported_at',
    comment:
      'Set when a feed patient import applied ≥1 patient row. Header-only ok drop does not set it. File-level wait, not patients exist in CDR.',
  })
  patientCsvImportedAt!: Date | null

  /**
   * Set when Phase 6a finished the catalog walk (including the no-op stamp
   * for orgs with zero billing facts). Null means remap is still pending.
   */
  @Column({
    type: 'datetime',
    precision: 3,
    nullable: true,
    name: 'billing_ids_remapped_at',
    comment:
      'Set when Phase 6a catalog walk finished (including no-op). Null means remap is still pending.',
  })
  billingIdsRemappedAt!: Date | null

  /**
   * Last catalog file 6a committed progress on. Null until the first flushed
   * remap chunk. Cleared when `billing_ids_remapped_at` is set.
   */
  @Column({ type: 'int', nullable: true, name: 'billing_remap_cursor_file_id' })
  billingRemapCursorFileId!: number | null

  /**
   * Last committed catalog data-row index in that file, or `-1` when the file
   * is fully done (do not Get it again).
   */
  @Column({ type: 'int', nullable: true, name: 'billing_remap_cursor_row' })
  billingRemapCursorRow!: number | null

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
