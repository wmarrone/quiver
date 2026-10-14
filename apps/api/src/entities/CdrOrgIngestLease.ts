import { Column, Entity, PrimaryColumn } from 'typeorm'

export type CdrOrgIngestLeaseClass =
  | 'incremental'
  | 'full'
  | 'attended'
  | 'background'
  | 'event'
  | 'collapse'

/**
 * Per-practice ingest mutex. One row per org. Heartbeat renews `expires_at`.
 * Scheduled classes (`incremental`, `full`) count toward Suno harvest caps.
 * `attended` does not. `background` shares the org primary key and uses
 * `workQueue.maxConcurrentHeavy` instead of the Suno heavy cap.
 */
@Entity('cdr_org_ingest_lease')
export class CdrOrgIngestLease {
  @PrimaryColumn({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 128 })
  holder!: string

  @Column({ type: 'varchar', length: 16 })
  class!: CdrOrgIngestLeaseClass

  @Column({ type: 'datetime', precision: 3, name: 'acquired_at' })
  acquiredAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date
}
