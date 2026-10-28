import { BeforeInsert, Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'
import { generateSlug } from '@quiver/types'
import type { ScheduledWorkKind, ScheduledWorkStatus } from '@quiver/types'

/**
 * One background job. `open_slot` is a generated column: the kind while
 * `pending`, otherwise null, so a running row does not block the next enqueue.
 */
@Entity('scheduled_work_item')
@Index('UQ_scheduled_work_item_org_open_slot', ['orgId', 'openSlot'], { unique: true })
export class ScheduledWorkItem {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 64 })
  kind!: ScheduledWorkKind

  @Column({ type: 'json', name: 'payload_json' })
  payloadJson!: unknown

  @Column({ type: 'varchar', length: 16 })
  status!: ScheduledWorkStatus

  @Column({ type: 'datetime', precision: 3, name: 'available_at' })
  availableAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'claimed_at' })
  claimedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'heartbeat_at' })
  heartbeatAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'finished_at' })
  finishedAt!: Date | null

  @Column({ type: 'varchar', length: 128, nullable: true })
  holder!: string | null

  @Column({ type: 'int', default: 0 })
  attempt!: number

  @Column({ type: 'varchar', length: 200, nullable: true, name: 'last_error' })
  lastError!: string | null

  @Column({ type: 'int', nullable: true, name: 'requested_by_user_id' })
  requestedByUserId!: number | null

  /**
   * Who asked for a planner rebuild. Set by enqueueVcpPrecompute.
   * A visit-date row stores the follow-on origin the handler may copy.
   */
  @Column({ type: 'varchar', length: 32, nullable: true })
  origin!: string | null

  /** Impersonated user at enqueue time. Null when nobody was impersonating. */
  @Column({ type: 'int', nullable: true, name: 'acting_as_user_id' })
  actingAsUserId!: number | null

  @Column({ type: 'varchar', length: 64, nullable: true })
  outcome!: string | null

  /** Numeric handler counts. Null until the row finishes. */
  @Column({ type: 'json', nullable: true, name: 'result_counts' })
  resultCounts!: Record<string, number> | null

  /** Generated. Present only while status is pending. */
  @Column({
    type: 'varchar',
    length: 64,
    nullable: true,
    name: 'open_slot',
    insert: false,
    update: false,
  })
  openSlot!: string | null

  @BeforeInsert()
  assignSlug(): void {
    if (this.slug == null || this.slug.length === 0) {
      this.slug = generateSlug()
    }
  }
}
