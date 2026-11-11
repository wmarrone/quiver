import { Column, Entity, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm'
import { Org } from './Org'

/**
 * How far the org's adjustment-type mapping has moved, and how far history
 * has been rewritten. A missing row reads as revision 0.
 */
@Entity('cdr_concession_mapping_revision')
export class CdrConcessionMappingRevision {
  @PrimaryColumn({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', name: 'current_revision', default: 0 })
  currentRevision!: number

  @Column({ type: 'int', name: 'recomputed_revision', default: 0 })
  recomputedRevision!: number

  @Column({ type: 'int', name: 'recomputing_revision', nullable: true })
  recomputingRevision!: number | null

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @OneToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org
}
