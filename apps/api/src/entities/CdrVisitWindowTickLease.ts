import { Column, Entity, PrimaryColumn } from 'typeorm'

/** Single-row lock (`id = 1` only) preventing overlapping 5-minute visit-window ticks. */
@Entity('cdr_visit_window_tick_lease')
export class CdrVisitWindowTickLease {
  @PrimaryColumn({ type: 'tinyint' })
  id!: number

  @Column({ type: 'varchar', length: 128 })
  holder!: string

  @Column({ type: 'datetime', precision: 3, name: 'acquired_at' })
  acquiredAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date
}
