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
import {
  generateSlug,
  type AcquisitionRofrChildStatus,
  type AcquisitionRofrTrigger,
} from '@quiver/types'
import { AcquisitionDeal } from './AcquisitionDeal'

@Entity('acquisition_deal_rofr')
@Index('IX_acquisition_deal_rofr_slug', ['slug'], { unique: true })
@Index('IX_acquisition_deal_rofr_deal', ['dealId'])
export class AcquisitionDealRofr {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'deal_id' })
  dealId!: number

  @Column({ type: 'varchar', length: 200 })
  holder!: string

  @Column({ type: 'varchar', length: 16 })
  trigger!: AcquisitionRofrTrigger

  @Column({ type: 'varchar', length: 32 })
  status!: AcquisitionRofrChildStatus

  @Column({ type: 'date', nullable: true, name: 'notice_on' })
  noticeOn!: string | null

  @Column({ type: 'date', nullable: true, name: 'exercise_window_end_on' })
  exerciseWindowEndOn!: string | null

  @Column({ type: 'date', nullable: true, name: 'close_by_on' })
  closeByOn!: string | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => AcquisitionDeal, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'deal_id' })
  deal!: AcquisitionDeal

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
