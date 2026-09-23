import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm'
import { VcpPlan } from './VcpPlan'

import type { VcpPlanUnitModel } from '@quiver/types'

export type VcpPlanRevisionStatus = 'draft' | 'published' | 'discarded'

export type VcpPlanWorkingSnapshot = {
  groups: Array<{
    slug: string
    name: string
    parentGroupSlug: string | null
    sortOrder: number
    deactivatedAt: string | null
  }>
  units: Array<{
    slug: string
    label: string
    groupSlug: string | null
    targetOrgId: number | null
    locationId: number | null
    operatingUnitId: number | null
    scopeKey: string | null
    model: VcpPlanUnitModel
    sortOrder: number
    deactivatedAt: string | null
  }>
}

@Entity('vcp_plan_revision')
@Unique('UQ_vcp_plan_revision_plan_number', ['planId', 'revisionNumber'])
@Index('IX_vcp_plan_revision_plan_status', ['planId', 'status'])
export class VcpPlanRevision {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'plan_id' })
  planId!: number

  @Column({ type: 'int', unsigned: true, name: 'revision_number' })
  revisionNumber!: number

  @Column({ type: 'varchar', length: 32 })
  status!: VcpPlanRevisionStatus

  /** Working groups/units at draft start; restore on discard. */
  @Column({ type: 'json', nullable: true, name: 'working_snapshot' })
  workingSnapshot!: VcpPlanWorkingSnapshot | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'published_at' })
  publishedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => VcpPlan, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'plan_id' })
  plan!: VcpPlan
}
