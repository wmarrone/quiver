import { Column, Entity, PrimaryColumn } from 'typeorm'

/** Single-row lock so two publisher ticks cannot dual-write outbound. */
@Entity('sage_export_publish_lease')
export class SageExportPublishLease {
  @PrimaryColumn({ type: 'tinyint' })
  id!: number

  @Column({ type: 'varchar', length: 128 })
  holder!: string

  @Column({ type: 'datetime', precision: 3, name: 'acquired_at' })
  acquiredAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date
}
