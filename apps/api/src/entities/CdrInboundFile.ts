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
import type { SunoFeedImportStatus, SunoFeedKind, SunoInboundFileStatus } from '@quiver/types'
import { CdrInboundDrop } from './CdrInboundDrop'

@Entity('cdr_inbound_file')
@Index('IX_cdr_inbound_file_practice_kind', ['sunoPracticeId', 'kind'])
export class CdrInboundFile {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'drop_id' })
  dropId!: number

  @Column({ type: 'varchar', length: 64, name: 'suno_practice_id' })
  sunoPracticeId!: string

  @Column({ type: 'varchar', length: 32 })
  kind!: SunoFeedKind

  @Column({ type: 'varchar', length: 1024, name: 'split_s3_key' })
  splitS3Key!: string

  @Column({ type: 'int', unsigned: true, name: 'row_count' })
  rowCount!: number

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'min_source_updated_at' })
  minSourceUpdatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'max_source_updated_at' })
  maxSourceUpdatedAt!: Date | null

  @Column({ type: 'varchar', length: 16 })
  status!: SunoInboundFileStatus

  /** Feed apply state. Splitter leaves null. */
  @Column({ type: 'varchar', length: 16, nullable: true, name: 'import_status' })
  importStatus!: SunoFeedImportStatus | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'imported_at' })
  importedAt!: Date | null

  @Column({ type: 'int', unsigned: true, nullable: true, name: 'applied_row_count' })
  appliedRowCount!: number | null

  @Column({ type: 'int', unsigned: true, nullable: true, name: 'deferred_row_count' })
  deferredRowCount!: number | null

  @Column({ type: 'int', unsigned: true, nullable: true, name: 'row_error_count' })
  rowErrorCount!: number | null

  /** Appointment rows with no patient id — not a row error. Splitter leaves null. */
  @Column({ type: 'int', unsigned: true, nullable: true, name: 'unattached_row_count' })
  unattachedRowCount!: number | null

  /** Last fully processed data row (0-based). Resume on the next tick. */
  @Column({ type: 'int', unsigned: true, nullable: true, name: 'import_cursor_row' })
  importCursorRow!: number | null

  /**
   * Set by the pre-launch billing reprocess job. While set, night-key aging
   * must not mark the file `gap`. Cleared when the file reaches `consumed`.
   */
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'reprocess_requested_at' })
  reprocessRequestedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => CdrInboundDrop, (drop) => drop.files, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'drop_id' })
  drop!: CdrInboundDrop

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
