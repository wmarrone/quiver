import { Column, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm'

/**
 * One in-flight or finished assistant create, keyed by the user and the
 * idempotency key. `resultJson` stays null while the first call is running.
 * Rows older than 10 minutes are deleted on that user's next claim.
 */
@Entity('assistant_write_idempotency')
@Unique('UQ_assistant_write_idempotency_user_key', ['userId', 'idempotencyKey'])
@Index('IX_assistant_write_idempotency_user_created', ['userId', 'createdAt'])
export class AssistantWriteIdempotency {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'user_id' })
  userId!: number

  @Column({ type: 'varchar', length: 64, name: 'idempotency_key' })
  idempotencyKey!: string

  @Column({ type: 'varchar', length: 64 })
  resource!: string

  @Column({ type: 'char', length: 64, name: 'data_hash' })
  dataHash!: string

  @Column({ type: 'text', name: 'result_json', nullable: true })
  resultJson!: string | null

  @Column({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date
}
