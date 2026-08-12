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
import { generateSlug, type VcpPlanUnitModel } from '@quiver/types'
import { Location } from './Location'
import { OperatingUnit } from './OperatingUnit'
import { Org } from './Org'
import { VcpPlan } from './VcpPlan'
import { VcpPlanGroup } from './VcpPlanGroup'

@Entity('vcp_plan_unit')
@Index('IX_vcp_plan_unit_plan_deactivated', ['planId', 'deactivatedAt'])
@Index('UQ_vcp_plan_unit_plan_scope', ['planId', 'scopeKey'], { unique: true })
export class VcpPlanUnit {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'plan_id' })
  planId!: number

  @Column({ type: 'int', nullable: true, name: 'group_id' })
  groupId!: number | null

  @Column({ type: 'varchar', length: 255 })
  label!: string

  @Column({ type: 'int', nullable: true, name: 'target_org_id' })
  targetOrgId!: number | null

  @Column({ type: 'int', nullable: true, name: 'location_id' })
  locationId!: number | null

  @Column({ type: 'int', nullable: true, name: 'operating_unit_id' })
  operatingUnitId!: number | null

  /**
   * Bound-unit uniqueness key (`org:{id}`, `org:{id}:loc:{id}`, or `org:{id}:ou:{id}`).
   * Null for unbound virtual units (MySQL allows multiple NULLs in a unique index).
   */
  @Column({ type: 'varchar', length: 64, nullable: true, name: 'scope_key' })
  scopeKey!: string | null

  @Column({ type: 'json' })
  model!: VcpPlanUnitModel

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
  @JoinColumn({ name: 'group_id' })
  group!: VcpPlanGroup | null

  @ManyToOne(() => Org, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'target_org_id' })
  targetOrg!: Org | null

  @ManyToOne(() => Location, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'location_id' })
  location!: Location | null

  @ManyToOne(() => OperatingUnit, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'operating_unit_id' })
  operatingUnit!: OperatingUnit | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
