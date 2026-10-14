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
import { generateSlug, type MarketingSupportListRunStatus } from '@quiver/types'
import { Org } from './Org'
import { User } from './User'
import { MarketingSupportList } from './MarketingSupportList'

@Entity('marketing_support_list_run')
@Index('IX_mslr_org_list', ['orgId', 'listId'])
export class MarketingSupportListRun {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', name: 'list_id' })
  listId!: number

  @Column({ type: 'datetime', precision: 3, name: 'started_at' })
  startedAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'finished_at' })
  finishedAt!: Date | null

  @Column({ type: 'int', nullable: true, name: 'actor_user_id' })
  actorUserId!: number | null

  @Column({ type: 'datetime', precision: 3, name: 'evaluation_at' })
  evaluationAt!: Date

  @Column({ type: 'int', name: 'match_count', default: 0 })
  matchCount!: number

  @Column({ type: 'int', name: 'new_hit_count', default: 0 })
  newHitCount!: number

  @Column({ type: 'varchar', length: 16 })
  status!: MarketingSupportListRunStatus

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'error_code' })
  errorCode!: string | null

  @Column({ type: 'json', nullable: true, name: 'delivery_summary_json' })
  deliverySummaryJson!: { csvDownloads?: number } | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => MarketingSupportList, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'list_id' })
  list!: MarketingSupportList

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
