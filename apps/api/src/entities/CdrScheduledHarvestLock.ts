import { Column, Entity, PrimaryColumn } from 'typeorm'

/**
 * Single-row leased lock for the scheduled CDR harvest job.
 * `id` is always 1. Acquire when missing or `expires_at < now`.
 */
@Entity('cdr_scheduled_harvest_lock')
export class CdrScheduledHarvestLock {
  @PrimaryColumn({ type: 'tinyint' })
  id!: number

  @Column({ type: 'varchar', length: 128 })
  holder!: string

  @Column({ type: 'datetime', precision: 3, name: 'acquired_at' })
  acquiredAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date
}
