import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import { generateSlug } from '@quiver/types'
import type {
  SunoInboundDropKind,
  SunoInboundDropStatus,
  SunoInboundFailureReason,
} from '@quiver/types'
import { CdrInboundFile } from './CdrInboundFile'

@Entity('cdr_inbound_drop')
@Index('UQ_cdr_inbound_drop_fingerprint', ['sourceFingerprint'], { unique: true })
@Index('IX_cdr_inbound_drop_delivery', ['deliveryId'])
@Index('IX_cdr_inbound_drop_received', ['receivedAt'])
export class CdrInboundDrop {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'varchar', length: 255, name: 'source_bucket' })
  sourceBucket!: string

  @Column({ type: 'varchar', length: 1024, name: 'source_key' })
  sourceKey!: string

  @Column({ type: 'varchar', length: 255, name: 'source_version_id' })
  sourceVersionId!: string

  /** sha256(bucket + key + version). Unique stand-in — InnoDB cannot unique-index a 1024-char key. */
  @Column({ type: 'char', length: 64, name: 'source_fingerprint' })
  sourceFingerprint!: string

  @Column({ type: 'varchar', length: 32 })
  kind!: SunoInboundDropKind

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'delivery_id' })
  deliveryId!: string | null

  @Column({ type: 'bigint', unsigned: true, name: 'object_bytes' })
  objectBytes!: string

  @Column({ type: 'int', unsigned: true, name: 'row_count' })
  rowCount!: number

  @Column({ type: 'int', unsigned: true, name: 'rows_unassigned' })
  rowsUnassigned!: number

  @Column({ type: 'int', unsigned: true, name: 'rows_malformed' })
  rowsMalformed!: number

  @Column({ type: 'int', unsigned: true, name: 'practice_count' })
  practiceCount!: number

  @Column({ type: 'varchar', length: 16 })
  status!: SunoInboundDropStatus

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'failure_reason' })
  failureReason!: SunoInboundFailureReason | null

  /** Inbound header row (column names). Not PHI. Off the admin GET. TEXT — patient headers exceed 1024. */
  @Column({ type: 'text', nullable: true, name: 'header_line' })
  headerLine!: string | null

  /** Terminator observed on the inbound object (`\\n` or `\\r\\n`). */
  @Column({ type: 'varchar', length: 2, nullable: true, name: 'header_newline' })
  headerNewline!: '\n' | '\r\n' | null

  @Column({ type: 'datetime', precision: 3, name: 'received_at' })
  receivedAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'split_finished_at' })
  splitFinishedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @OneToMany(() => CdrInboundFile, (file) => file.drop)
  files!: CdrInboundFile[]

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
