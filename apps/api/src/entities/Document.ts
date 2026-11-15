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

@Entity('document')
@Index('IX_document_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_document_host', ['orgId', 'hostType', 'hostId', 'deactivatedAt'])
export class Document {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  /** Code from `DOCUMENT_HOST_TYPES` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, name: 'host_type' })
  hostType!: number

  /** Internal id of the host row (org / location / equipment / vendor_contract / ops_license). */
  @Column({ type: 'int', name: 'host_id' })
  hostId!: number

  /** Code from `DOCUMENT_TYPES` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, name: 'document_type' })
  documentType!: number

  @Column({ type: 'varchar', length: 255 })
  title!: string

  @Column({ type: 'varchar', length: 255, name: 'file_name' })
  fileName!: string

  @Column({ type: 'varchar', length: 127, name: 'content_type' })
  contentType!: string

  /** Null until confirm verifies the object in S3. */
  @Column({ type: 'bigint', nullable: true, name: 'byte_size' })
  byteSize!: string | null

  @Column({ type: 'varchar', length: 512, unique: true, name: 'storage_key' })
  storageKey!: string

  /** Code from `DOCUMENT_STATUSES` in `@quiver/types` (`pending` | `stored`). */
  @Column({ type: 'tinyint', unsigned: true })
  status!: number

  @Column({ type: 'int', nullable: true, name: 'uploaded_by_user_id' })
  uploadedByUserId!: number | null

  /** Assistant grant that requested the upload. Null for a web session. */
  @Column({ type: 'int', nullable: true, name: 'uploaded_via_grant_id' })
  uploadedViaGrantId!: number | null

  @Column({ type: 'varchar', length: 1024, nullable: true, name: 'storage_version_id' })
  storageVersionId!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true })
  etag!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'confirmed_at' })
  confirmedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'version_swept_at' })
  versionSweptAt!: Date | null

  @Column({ type: 'text', nullable: true })
  notes!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'uploaded_by_user_id' })
  uploadedByUser!: User | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
