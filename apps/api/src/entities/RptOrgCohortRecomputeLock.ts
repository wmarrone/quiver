import { Column, Entity, PrimaryColumn } from 'typeorm'

/** One cohort recompute holder per org. Not an ingest lease. */
@Entity('rpt_org_cohort_recompute_lock')
export class RptOrgCohortRecomputeLock {
  @PrimaryColumn({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 64 })
  holder!: string

  @Column({ type: 'datetime', precision: 3, name: 'acquired_at' })
  acquiredAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date
}
