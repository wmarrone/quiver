import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm'

/** One dry-run grant. Channel is `cli` or `operator`. One use, or 24 hours. */
@Entity('cohort_recompute_receipt')
export class CohortRecomputeReceipt {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'varchar', length: 16 })
  channel!: 'cli' | 'operator'

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', name: 'trailing_months' })
  trailingMonths!: number

  @Column({ type: 'int', name: 'definition_version' })
  definitionVersion!: number

  @Column({ type: 'int', nullable: true, name: 'requested_by_user_id' })
  requestedByUserId!: number | null

  @Column({ type: 'int', nullable: true, name: 'acting_as_user_id' })
  actingAsUserId!: number | null

  @Column({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'used_at' })
  usedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date
}
