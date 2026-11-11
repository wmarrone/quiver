import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm'
import type { VcpCommittedOutputs, VcpMonthlyDriverKey } from '@quiver/types'
import { VcpPlan } from './VcpPlan'
import { VcpPlanUnit } from './VcpPlanUnit'

export type VcpPlanFrozenMonthEngine = {
  revenue: number
  revPriv: number
  revTpa: number
  haidPriv: number
  haidTpa: number
  newBuyers: number
  buyersPriv: number
  fitsTpa: number
  hoursAvailable: number | null
}

export type VcpPlanFrozenMonthPayload = {
  drivers: Partial<Record<VcpMonthlyDriverKey, number | boolean>>
  engine: VcpPlanFrozenMonthEngine
  outputs: VcpCommittedOutputs
  /** Plan-line counterpart for Site Baseline / group rollups. Absence means copy `outputs`. */
  baseline?: {
    engine: VcpPlanFrozenMonthEngine
    outputs: VcpCommittedOutputs
  }
  groupSlug?: string | null
  groupName?: string | null
  parentGroupSlug?: string | null
  db?: number
}

@Entity('vcp_plan_frozen_month')
@Index('UQ_vcp_plan_frozen_month_active', ['activeAddr'], { unique: true })
@Index('IX_vcp_plan_frozen_month_plan_rev', ['planId', 'revisionNumber'])
export class VcpPlanFrozenMonth {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'plan_id' })
  planId!: number

  @Column({ type: 'int', unsigned: true, name: 'revision_number' })
  revisionNumber!: number

  @Column({ type: 'int', name: 'unit_id' })
  unitId!: number

  @Column({ type: 'smallint', unsigned: true })
  year!: number

  @Column({ type: 'tinyint', unsigned: true })
  month!: number

  @Column({ type: 'varchar', length: 24, name: 'unit_slug' })
  unitSlug!: string

  @Column({ type: 'varchar', length: 255 })
  label!: string

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'scope_key' })
  scopeKey!: string | null

  @Column({ type: 'int', nullable: true, name: 'location_id' })
  locationId!: number | null

  @Column({ type: 'json' })
  payload!: VcpPlanFrozenMonthPayload

  @Column({ type: 'smallint', unsigned: true, name: 'projection_months' })
  projectionMonths!: 12 | 24 | 36 | 60

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  /**
   * One live row per plan, revision, unit, and month. A deactivated row stores
   * NULL, so the previous published numbers stay readable after a re-freeze.
   */
  @Column({
    type: 'varchar',
    length: 96,
    nullable: true,
    name: 'active_addr',
    insert: false,
    update: false,
    generatedType: 'STORED',
    asExpression:
      "CASE WHEN `deactivated_at` IS NULL THEN CONCAT_WS(':', `plan_id`, `revision_number`, `unit_id`, `year`, `month`) ELSE NULL END",
  })
  activeAddr!: string | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @ManyToOne(() => VcpPlan, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'plan_id' })
  plan!: VcpPlan

  @ManyToOne(() => VcpPlanUnit, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'unit_id' })
  unit!: VcpPlanUnit
}
