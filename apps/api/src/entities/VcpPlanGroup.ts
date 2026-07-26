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
import { VcpPlan } from './VcpPlan'

@Entity('vcp_plan_group')
@Index('IX_vcp_plan_group_plan_deactivated', ['planId', 'deactivatedAt'])
export class VcpPlanGroup {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'plan_id' })
  planId!: number

  @Column({ type: 'int', nullable: true, name: 'parent_group_id' })
  parentGroupId!: number | null

  @Column({ type: 'varchar', length: 255 })
  name!: string

  @Column({ type: 'int', name: 'sort_order', default: 0 })
  sortOrder!: number

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => VcpPlan, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'plan_id' })
  plan!: VcpPlan

  @ManyToOne(() => VcpPlanGroup, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'parent_group_id' })
  parentGroup!: VcpPlanGroup | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
