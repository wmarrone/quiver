import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { Org } from './Org'

/**
 * Dedicated per-org lease for visit-day intake pulls (Lane B, QVR-221).
 * Independent of `cdr_org_ingest_lease` so Lane B never blocks or gets blocked
 * by Lane A's Suno patient/visit refresh.
 */
@Entity('cdr_intake_visit_day_lease')
export class CdrIntakeVisitDayLease {
  @PrimaryColumn({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 128 })
  holder!: string

  @Column({ type: 'datetime', precision: 3, name: 'acquired_at' })
  acquiredAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org
}
