import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm'
import { generateSlug, type SageBillingKind } from '@quiver/types'

@Entity('sage_export_publish')
@Index('IX_sage_export_publish_night_kind', ['nightKey', 'kind'])
export class SageExportPublish {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'char', length: 10, name: 'night_key' })
  nightKey!: string

  @Column({ type: 'varchar', length: 32 })
  kind!: SageBillingKind

  @Column({ type: 'varchar', length: 1024, name: 'outbound_key' })
  outboundKey!: string

  @Column({ type: 'char', length: 64, name: 'source_fingerprint' })
  sourceFingerprint!: string

  @Column({ type: 'int', unsigned: true, name: 'row_count' })
  rowCount!: number

  @Column({ type: 'datetime', precision: 3, name: 'published_at' })
  publishedAt!: Date

  @Column({ type: 'varchar', length: 16 })
  status!: 'ok' | 'failed'

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
