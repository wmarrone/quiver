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
import { generateSlug } from '@quiver/types'
import { Org } from './Org'
import { User } from './User'

@Entity('cdr_ingestion_run')
@Index('IX_cdr_ingestion_run_org_created', ['orgId', 'createdAt'])
@Index('IX_cdr_ingestion_run_org_finished', ['orgId', 'finishedAt'])
@Index('IX_cdr_ingestion_run_org_started', ['orgId', 'startedAt'])
export class CdrIngestionRun {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_system' })
  ehrSystem!: number | null

  @Column({ type: 'tinyint', unsigned: true, name: 'import_mechanism' })
  importMechanism!: number

  @Column({ type: 'varchar', length: 1024, default: '', name: 'source_ref' })
  sourceRef!: string

  @Column({ type: 'int', nullable: true, name: 'actor_user_id' })
  actorUserId!: number | null

  @Column({ type: 'datetime', precision: 3, name: 'started_at' })
  startedAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'finished_at' })
  finishedAt!: Date | null

  @Column({ type: 'varchar', length: 16, default: 'running' })
  status!: string

  @Column({ type: 'int', default: 0, name: 'records_seen' })
  recordsSeen!: number

  @Column({ type: 'int', default: 0, name: 'records_written' })
  recordsWritten!: number

  @Column({ type: 'int', default: 0, name: 'records_skipped' })
  recordsSkipped!: number

  @Column({ type: 'json', nullable: true, name: 'errors_summary' })
  errorsSummary!: Record<string, unknown> | null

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

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'actor_user_id' })
  actorUser!: User | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
