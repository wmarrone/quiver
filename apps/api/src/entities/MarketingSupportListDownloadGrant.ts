import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm'
import { generateSlug } from '@quiver/types'
import { Org } from './Org'
import { MarketingSupportList } from './MarketingSupportList'
import { User } from './User'

@Entity('marketing_support_list_download_grant')
@Index('IX_msldg_org_list', ['orgId', 'listId'])
export class MarketingSupportListDownloadGrant {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', name: 'list_id' })
  listId!: number

  /** Normalized recipient. Null on rows revoked by the magic-link migration. */
  @Column({ type: 'varchar', length: 255, nullable: true, name: 'recipient_email' })
  recipientEmail!: string | null

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'verified_at' })
  verifiedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'downloaded_at' })
  downloadedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'revoked_at' })
  revokedAt!: Date | null

  @Column({ type: 'json', name: 'member_slugs_json' })
  memberSlugsJson!: string[]

  @Column({ type: 'json', name: 'column_keys_json' })
  columnKeysJson!: string[]

  @Column({ type: 'int', nullable: true, name: 'created_by_user_id' })
  createdByUserId!: number | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => MarketingSupportList, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'list_id' })
  list!: MarketingSupportList

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser!: User | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) this.slug = generateSlug()
  }
}
