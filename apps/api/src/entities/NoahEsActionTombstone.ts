import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'

/**
 * One retired Noah action id per org.
 * `action_id` is an EHR identifier, the same PHI-adjacent class as
 * `noah_es_event.resource_id`. Kept indefinitely.
 */
@Entity('noah_es_action_tombstone')
@Index('UQ_noah_es_action_tombstone_org_action', ['orgId', 'actionId'], { unique: true })
export class NoahEsActionTombstone {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 128, name: 'action_id' })
  actionId!: string

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'transmission_at' })
  transmissionAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date
}
