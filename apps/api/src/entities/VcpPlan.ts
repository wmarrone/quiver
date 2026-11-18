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
  type VcpPlanKind,
  type VcpPlanStatus,
  type VcpPlanUnitModel,
} from '@quiver/types'
import { Org } from './Org'

@Entity('vcp_plan')
@Index('IX_vcp_plan_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_vcp_plan_org_status', ['orgId', 'status'])
export class VcpPlan {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 255 })
  name!: string

  @Column({ type: 'varchar', length: 32 })
  status!: VcpPlanStatus

  @Column({ type: 'varchar', length: 32 })
  kind!: VcpPlanKind

  /**
   * Calendar date (`YYYY-MM-01`). `utc` keeps mysql2's UTC-midnight Date
   * on that day. Local formatting shifts January 1 to December 31, which then
   * fails the first-of-month check and the projection returns no sites.
   */
  @Column({ type: 'date', nullable: true, name: 'start_date', utc: true })
  startDate!: string | null

  @Column({ type: 'date', nullable: true, name: 'end_date', utc: true })
  endDate!: string | null

  @Column({ type: 'smallint', unsigned: true, name: 'projection_months', default: 36 })
  projectionMonths!: 12 | 24 | 36 | 60

  @Column({ type: 'int', unsigned: true, nullable: true, name: 'published_revision_number' })
  publishedRevisionNumber!: number | null

  @Column({ type: 'json', nullable: true, name: 'default_model' })
  defaultModel!: VcpPlanUnitModel | null

  @Column({ type: 'text', nullable: true })
  notes!: string | null

  /** Internal. Which hydration output this plan's bases were written with. */
  @Column({ type: 'smallint', unsigned: true, name: 'hydration_version', default: 0 })
  hydrationVersion!: number

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
