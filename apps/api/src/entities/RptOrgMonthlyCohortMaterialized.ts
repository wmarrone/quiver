import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import { Org } from './Org'

/** Watermark row per org/month — not a count cache; cohort counts come from member rows. */
@Entity('rpt_org_monthly_cohort_materialized')
@Index('UQ_rpt_org_monthly_cohort_materialized_org_month', ['orgId', 'year', 'month'], {
  unique: true,
})
export class RptOrgMonthlyCohortMaterialized {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'smallint' })
  year!: number

  /** Calendar month 1–12 (UTC). */
  @Column({ type: 'tinyint' })
  month!: number

  @Column({ type: 'datetime', precision: 3, name: 'computed_at' })
  computedAt!: Date

  /** Deployed definition version that wrote this watermark. Null means not stamped. */
  @Column({ type: 'int', name: 'definition_version', nullable: true })
  definitionVersion!: number | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org
}
