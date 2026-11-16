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

export type RptOrgMonthlyCohortType = 'new_patient' | 'repurchase'

@Entity('rpt_org_monthly_cohort_member')
@Index(
  'UQ_rpt_org_monthly_cohort_member_org_loc_month_cohort_patient',
  ['orgId', 'locationId', 'year', 'month', 'cohortType', 'patientId'],
  { unique: true },
)
@Index('IX_rpt_org_monthly_cohort_member_org_month', ['orgId', 'year', 'month', 'cohortType'])
@Index('IX_rpt_org_monthly_cohort_member_org_loc_month', [
  'orgId',
  'locationId',
  'year',
  'month',
  'cohortType',
])
export class RptOrgMonthlyCohortMember {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  /**
   * Attributed location for the cohort event.
   * 0 = unattributed (source visit.location_id was null).
   */
  @Column({ type: 'int', name: 'location_id', default: 0 })
  locationId!: number

  @Column({ type: 'smallint' })
  year!: number

  /** Calendar month 1–12 of the visit date. */
  @Column({ type: 'tinyint' })
  month!: number

  @Column({ type: 'varchar', length: 16, name: 'cohort_type' })
  cohortType!: RptOrgMonthlyCohortType

  @Column({ type: 'int', name: 'patient_id' })
  patientId!: number

  /** Calendar date (YYYY-MM-DD) of the cohort's earliest qualifying hearing test. */
  @Column({ type: 'date', name: 'test_date', nullable: true })
  testDate!: string | null

  @Column({ type: 'datetime', precision: 3, name: 'computed_at' })
  computedAt!: Date

  /** Deployed definition version that wrote this row. Null means not stamped. */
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
