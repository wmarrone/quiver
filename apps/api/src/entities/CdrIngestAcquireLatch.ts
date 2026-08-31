import { Entity, PrimaryColumn } from 'typeorm'

/**
 * Singleton row locked only for the milliseconds of count-and-insert
 * when acquiring a per-org ingest lease. `id` is always 1.
 */
@Entity('cdr_ingest_acquire_latch')
export class CdrIngestAcquireLatch {
  @PrimaryColumn({ type: 'tinyint' })
  id!: number
}
