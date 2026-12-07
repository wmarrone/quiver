import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm'
import { CdrIngestionRun } from './CdrIngestionRun'
import { Org } from './Org'

/**
 * Per-org Suno intake sync watermark and per-org snapshot-write lock row (QVR-221).
 */
@Entity('cdr_intake_sync_state')
export class CdrIntakeSyncState {
  @PrimaryColumn({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'submissions_updated_through' })
  submissionsUpdatedThrough!: Date | null

  @Column({ type: 'bigint', nullable: true, name: 'last_run_id' })
  lastRunId!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'last_synced_at' })
  lastSyncedAt!: Date | null

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => CdrIngestionRun, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'last_run_id' })
  lastRun!: CdrIngestionRun | null
}
