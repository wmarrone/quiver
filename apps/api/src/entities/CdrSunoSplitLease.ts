import { Column, Entity, PrimaryColumn } from 'typeorm'

/** Single-row lock so two splitter tasks do not drain the inbound folder at once. */
@Entity('cdr_suno_split_lease')
export class CdrSunoSplitLease {
  @PrimaryColumn({ type: 'tinyint' })
  id!: number

  @Column({ type: 'varchar', length: 128 })
  holder!: string

  @Column({ type: 'datetime', precision: 3, name: 'acquired_at' })
  acquiredAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date
}
