import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'

/**
 * A NOAH write inserts one row before it calls HIMSA.
 * This increment creates, reads, and deletes expired rows. It does not insert.
 */
@Entity('noah_es_write_echo')
@Index('IX_noah_es_write_echo_due', ['connectionId', 'expiresAt'])
@Index('IX_noah_es_write_echo_correlation', ['connectionId', 'correlationId'])
export class NoahEsWriteEcho {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'connection_id' })
  connectionId!: number

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'correlation_id' })
  correlationId!: string | null

  @Column({ type: 'varchar', length: 128, name: 'patient_resource_id' })
  patientResourceId!: string

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date
}
