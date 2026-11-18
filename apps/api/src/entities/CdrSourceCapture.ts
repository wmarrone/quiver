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
import { generateSlug, type NoahParseRejection } from '@quiver/types'
import { Org } from './Org'
import { CdrIngestionRun } from './CdrIngestionRun'

@Entity('cdr_source_capture')
@Index('IX_cdr_source_capture_org_first_run', ['orgId', 'firstRunId'])
@Index('IX_cdr_source_capture_org_last_run', ['orgId', 'lastRunId'])
@Index('IX_cdr_source_capture_org_created', ['orgId', 'createdAt'])
@Index('IX_cdr_source_capture_history', [
  'orgId',
  'ehrSystem',
  'ehrRecordKind',
  'ehrRecordId',
  'firstSeenAt',
])
@Index(
  'UQ_cdr_source_capture_dedup',
  ['orgId', 'ehrSystem', 'ehrRecordKind', 'ehrRecordId', 'hashVersion', 'payloadHash'],
  { unique: true },
)
export class CdrSourceCapture {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'bigint', name: 'first_run_id' })
  firstRunId!: string

  @Column({ type: 'bigint', name: 'last_run_id' })
  lastRunId!: string

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_system' })
  ehrSystem!: number | null

  @Column({ type: 'varchar', length: 40, name: 'ehr_record_kind' })
  ehrRecordKind!: string

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'ehr_record_id' })
  ehrRecordId!: string | null

  @Column({ type: 'char', length: 64, name: 'payload_hash' })
  payloadHash!: string

  @Column({ type: 'smallint', unsigned: true, default: 1, name: 'hash_version' })
  hashVersion!: number

  /**
   * Null when a newer NOAH ES row superseded this one, or when this row was
   * refused because the raw JSON was over the whole-capture cap. A current row
   * (`superseded_at` null) with a null payload was refused and left any older
   * payload in place.
   */
  @Column({ type: 'json', nullable: true, name: 'raw_payload' })
  rawPayload!: Record<string, unknown> | null

  /** Key names dropped by the per-string capture cap. Null means nothing was dropped. */
  @Column({ type: 'json', nullable: true, name: 'omitted_paths_json' })
  omittedPathsJson!: string[] | null

  /** Parse and capture-cap rejections. Reason and byte size only. Null means none. */
  @Column({ type: 'json', nullable: true, name: 'parse_rejections_json' })
  parseRejectionsJson!: NoahParseRejection[] | null

  /** Set when a newer NOAH ES capture replaced this row's raw payload. */
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'superseded_at' })
  supersededAt!: Date | null

  @Column({ type: 'datetime', precision: 3, name: 'first_seen_at' })
  firstSeenAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'last_seen_at' })
  lastSeenAt!: Date

  @Column({ type: 'int', unsigned: true, default: 1, name: 'seen_count' })
  seenCount!: number

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'archived_at' })
  archivedAt!: Date | null

  @Column({ type: 'varchar', length: 1024, nullable: true, name: 'archive_uri' })
  archiveUri!: string | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => CdrIngestionRun, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'first_run_id' })
  firstRun!: CdrIngestionRun

  @ManyToOne(() => CdrIngestionRun, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'last_run_id' })
  lastRun!: CdrIngestionRun

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
