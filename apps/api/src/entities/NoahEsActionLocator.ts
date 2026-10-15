import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'

/**
 * Ties a NOAH ES action capture to the patient it was fetched for.
 * The capture row is keyed by the action id. This row is the lookup.
 * It does not store the payload.
 */
@Entity('noah_es_action_locator')
@Index('UQ_noah_es_action_locator_org_action', ['orgId', 'actionId'], { unique: true })
@Index('IX_noah_es_action_locator_org_patient', ['orgId', 'patientId'])
@Index('IX_noah_es_action_locator_org_removed', ['orgId', 'removedAt'])
export class NoahEsActionLocator {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 128, name: 'action_id' })
  actionId!: string

  @Column({ type: 'int', name: 'patient_id' })
  patientId!: number

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'session_id' })
  sessionId!: string | null

  @Column({ type: 'smallint', unsigned: true, nullable: true, name: 'data_type' })
  dataType!: number | null

  /** Noah event time this action was removed, or the tombstone created_at when Noah sent no transmission time. */
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'removed_at' })
  removedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date
}
