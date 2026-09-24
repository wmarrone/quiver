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
import { generateSlug, type MarketingSupportListStatus } from '@quiver/types'
import { Org } from './Org'
import { User } from './User'

@Entity('marketing_support_list')
@Index('IX_msl_org_deactivated', ['orgId', 'deactivatedAt'])
export class MarketingSupportList {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 120 })
  name!: string

  @Column({ type: 'varchar', length: 2000, nullable: true })
  description!: string | null

  @Column({ type: 'varchar', length: 16 })
  status!: MarketingSupportListStatus

  @Column({ type: 'boolean', name: 'stream_dedupe', default: true })
  streamDedupe!: boolean

  @Column({ type: 'json', name: 'criteria_json' })
  criteriaJson!: unknown

  @Column({ type: 'json', name: 'column_selection_json' })
  columnSelectionJson!: unknown

  @Column({ type: 'varchar', length: 1000, nullable: true, name: 'plain_english_cache' })
  plainEnglishCache!: string | null

  @Column({ type: 'varchar', length: 2048, nullable: true, name: 'webhook_url' })
  webhookUrl!: string | null

  @Column({ type: 'varchar', length: 8, nullable: true, name: 'webhook_method' })
  webhookMethod!: 'GET' | 'POST' | null

  @Column({ type: 'text', nullable: true, name: 'webhook_template' })
  webhookTemplate!: string | null

  /** JSON array of `{ name, ciphertext }`. Header values never leave as plaintext. */
  @Column({ type: 'text', nullable: true, name: 'webhook_headers_json' })
  webhookHeadersJson!: string | null

  @Column({ type: 'int', nullable: true, name: 'created_by_user_id' })
  createdByUserId!: number | null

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
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser!: User | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
