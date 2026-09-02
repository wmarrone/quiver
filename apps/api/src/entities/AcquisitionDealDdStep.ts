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
  type AcquisitionDdPosture,
  type AcquisitionDdStepStatus,
} from '@quiver/types'
import { AcquisitionDeal } from './AcquisitionDeal'

@Entity('acquisition_deal_dd_step')
@Index('IX_acquisition_deal_dd_step_slug', ['slug'], { unique: true })
@Index('IX_acquisition_deal_dd_step_deal', ['dealId'])
export class AcquisitionDealDdStep {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'deal_id' })
  dealId!: number

  @Column({ type: 'varchar', length: 200 })
  title!: string

  @Column({ type: 'varchar', length: 16 })
  posture!: AcquisitionDdPosture

  @Column({ type: 'varchar', length: 16 })
  status!: AcquisitionDdStepStatus

  @Column({ type: 'int', name: 'sort_order', default: 0 })
  sortOrder!: number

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
