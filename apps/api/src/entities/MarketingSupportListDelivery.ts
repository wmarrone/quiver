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

export type MarketingDeliveryKind = 'csv' | 'webhook' | 'otp'
export type MarketingDeliveryStatus = 'completed' | 'failed' | 'issued'

@Entity('marketing_support_list_delivery')
@Index('IX_msld_org_list', ['orgId', 'listId', 'createdAt'])
export class MarketingSupportListDelivery {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', name: 'list_id' })
  listId!: number

  @Column({ type: 'varchar', length: 16 })
  kind!: MarketingDeliveryKind

  @Column({ type: 'varchar', length: 16 })
  status!: MarketingDeliveryStatus

  @Column({ type: 'int', name: 'row_count', default: 0 })
  rowCount!: number

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'error_code' })
  errorCode!: string | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => MarketingSupportList, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'list_id' })
  list!: MarketingSupportList

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) this.slug = generateSlug()
  }
}
