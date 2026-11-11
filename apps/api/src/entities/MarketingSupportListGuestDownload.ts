import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { Org } from './Org'
import { MarketingSupportList } from './MarketingSupportList'
import { MarketingSupportListDownloadGrant } from './MarketingSupportListDownloadGrant'

export type MarketingGuestDownloadMode = 'full' | 'runs'

/** One row per guest CSV download. No slug and no copied email. */
@Entity('marketing_support_list_guest_download')
@Index('IX_mslgd_grant', ['grantId'])
export class MarketingSupportListGuestDownload {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', name: 'list_id' })
  listId!: number

  @Column({ type: 'int', name: 'grant_id' })
  grantId!: number

  @Column({ type: 'datetime', precision: 3, name: 'downloaded_at' })
  downloadedAt!: Date

  @Column({ type: 'varchar', length: 8 })
  mode!: MarketingGuestDownloadMode

  @Column({ type: 'boolean', name: 'includes_earlier_items' })
  includesEarlierItems!: boolean

  @Column({ type: 'int', name: 'row_count' })
  rowCount!: number

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => MarketingSupportList, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'list_id' })
  list!: MarketingSupportList

  @ManyToOne(() => MarketingSupportListDownloadGrant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'grant_id' })
  grant!: MarketingSupportListDownloadGrant
}
