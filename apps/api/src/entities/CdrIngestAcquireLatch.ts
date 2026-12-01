import { Column, Entity, PrimaryColumn } from 'typeorm'

/**
 * Singleton row locked only for the milliseconds of count-and-insert
 * when acquiring a per-org ingest lease. `id` is always 1.
 * Also carries the short-TTL scheduled-priority gate so the 30-minute harvest
 * claims freed cap slots ahead of visit-window refreshes without pre-emption.
 */
@Entity('cdr_ingest_acquire_latch')
export class CdrIngestAcquireLatch {
  @PrimaryColumn({ type: 'tinyint' })
  id!: number

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'scheduled_priority_holder' })
  scheduledPriorityHolder!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'scheduled_priority_expires_at' })
  scheduledPriorityExpiresAt!: Date | null
}
