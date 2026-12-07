import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm'
import type { UnmatchedIntakeReason } from '@quiver/types'
import { CdrIntakeSnapshot } from './CdrIntakeSnapshot'
import { CdrPatient } from './CdrPatient'
import { CdrVisit } from './CdrVisit'
import { Org } from './Org'

/**
 * Mutable 1:1 link row for an immutable `cdr_intake_snapshot` (QVR-221).
 * Holds patient/visit links and unmatched queue reason only; demographic
 * discrepancies are computed live on read (FLO221P-3).
 */
@Entity('cdr_intake_snapshot_link')
@Index('IX_cdr_intake_snapshot_link_org_patient', ['orgId', 'patientId'])
@Index('IX_cdr_intake_snapshot_link_org_visit', ['orgId', 'visitId'])
@Index('IX_cdr_intake_snapshot_link_org_unmatched', ['orgId', 'unmatchedReason', 'snapshotId'])
export class CdrIntakeSnapshotLink {
  @PrimaryColumn({ type: 'bigint', name: 'snapshot_id' })
  snapshotId!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', nullable: true, name: 'patient_id' })
  patientId!: number | null

  @Column({ type: 'bigint', nullable: true, name: 'visit_id' })
  visitId!: string | null

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'unmatched_reason' })
  unmatchedReason!: UnmatchedIntakeReason | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'linked_at' })
  linkedAt!: Date | null

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @OneToOne(() => CdrIntakeSnapshot, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'snapshot_id' })
  snapshot!: CdrIntakeSnapshot

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => CdrPatient, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'patient_id' })
  patient!: CdrPatient | null

  @ManyToOne(() => CdrVisit, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'visit_id' })
  visit!: CdrVisit | null
}
