import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'

/**
 * One retired Noah patient guid per org.
 * `noah_guid` and `merged_into_guid` are EHR identifiers, the same
 * PHI-adjacent class as `noah_es_event.resource_id`. Kept indefinitely.
 */
@Entity('noah_es_guid_tombstone')
@Index('UQ_noah_es_guid_tombstone_org_guid', ['orgId', 'noahGuid'], { unique: true })
@Index('IX_noah_es_guid_tombstone_merged_into', ['orgId', 'mergedIntoGuid'])
@Index('IX_noah_es_guid_tombstone_patient', ['orgId', 'patientId', 'kind'])
export class NoahEsGuidTombstone {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 36, name: 'noah_guid' })
  noahGuid!: string

  @Column({ type: 'varchar', length: 16 })
  kind!: 'deleted' | 'merged'

  @Column({ type: 'varchar', length: 36, nullable: true, name: 'merged_into_guid' })
  mergedIntoGuid!: string | null

  @Column({ type: 'int', nullable: true, name: 'patient_id' })
  patientId!: number | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'transmission_at' })
  transmissionAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date
}
