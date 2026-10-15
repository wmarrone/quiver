import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'

export const NOAH_ES_EVENT_STATUSES = [
  'pending',
  'running',
  'succeeded',
  'failed',
  'collapsed',
  'ignored',
] as const

export type NoahEsEventStatus = (typeof NOAH_ES_EVENT_STATUSES)[number]

@Entity('noah_es_event')
@Index('UQ_noah_es_event_delivery', ['connectionId', 'notificationEventId'], { unique: true })
@Index('IX_noah_es_event_pending', ['connectionId', 'status', 'availableAt'])
@Index('IX_noah_es_event_status', ['status', 'availableAt'])
@Index('IX_noah_es_event_connection_created', ['connectionId', 'createdAt'])
export class NoahEsEvent {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'connection_id' })
  connectionId!: number

  @Column({ type: 'varchar', length: 128, name: 'notification_event_id' })
  notificationEventId!: string

  @Column({ type: 'varchar', length: 64, name: 'event_type' })
  eventType!: string

  @Column({ type: 'varchar', length: 16 })
  status!: NoahEsEventStatus

  @Column({ type: 'varchar', length: 64, nullable: true })
  outcome!: string | null

  @Column({ type: 'int', unsigned: true, default: 0 })
  attempt!: number

  @Column({ type: 'datetime', precision: 3, name: 'available_at' })
  availableAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'heartbeat_at' })
  heartbeatAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'claimed_at' })
  claimedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'finished_at' })
  finishedAt!: Date | null

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'last_error' })
  lastError!: string | null

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'resource_id' })
  resourceId!: string | null

  @Column({ type: 'varchar', length: 2048, nullable: true })
  href!: string | null

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'correlation_id' })
  correlationId!: string | null

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'tenant_id' })
  tenantId!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'transmission_at' })
  transmissionAt!: Date | null

  @Column({ type: 'varchar', length: 36, nullable: true, name: 'merge_survivor_guid' })
  mergeSurvivorGuid!: string | null

  @Column({ type: 'text', nullable: true, name: 'reference_ids_json' })
  referenceIdsJson!: string | null

  /** Lease holder that claimed this row. Reclaim updates match it. */
  @Column({ type: 'varchar', length: 128, nullable: true, name: 'claimed_by' })
  claimedBy!: string | null

  /** Ingestion run that owns the claim. */
  @Column({ type: 'varchar', length: 32, nullable: true, name: 'run_id' })
  runId!: string | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date
}
