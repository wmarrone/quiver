import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import { generateSlug } from '@quiver/types'
import { CdrPatient } from './CdrPatient'
import { CdrVisit } from './CdrVisit'
import { Org } from './Org'
import { User } from './User'

/**
 * One provider presenting Care screens to one patient (QVR-213). Holds identifiers only: no
 * patient name, DOB, or screen content. `deactivatedAt` is the soft-delete column.
 */
@Entity('care_presenter_session')
@Index('IX_care_presenter_session_org_patient', ['orgId', 'patientId', 'startedAt'])
@Index('IX_care_presenter_session_org_open', ['orgId', 'endedAt'])
export class CarePresenterSession {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', name: 'patient_id' })
  patientId!: number

  /** Current visit. Changes only for a same-calendar-day continuation (AC-44). */
  @Column({ type: 'bigint', name: 'visit_id' })
  visitId!: string

  @Column({ type: 'int', name: 'presenter_user_id' })
  presenterUserId!: number

  /** Set when the operator started the session while acting as this user. Null otherwise. */
  @Column({ type: 'int', name: 'acting_as_user_id', nullable: true })
  actingAsUserId!: number | null

  @Column({ type: 'datetime', precision: 3, name: 'started_at' })
  startedAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'last_seen_at' })
  lastSeenAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'suspended_at' })
  suspendedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ended_at' })
  endedAt!: Date | null

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'end_reason' })
  endReason!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  /** DB-owned: the presenter while the session is open, NULL after. Unique with `org_id`, so one open per user per org. */
  @Column({
    type: 'int',
    nullable: true,
    name: 'active_presenter_user_id',
    insert: false,
    update: false,
    select: true,
    generatedType: 'STORED',
    asExpression: 'IF(`ended_at` IS NULL, `presenter_user_id`, NULL)',
  })
  activePresenterUserId!: number | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => CdrPatient, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'patient_id' })
  patient!: CdrPatient

  @ManyToOne(() => CdrVisit, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'visit_id' })
  visit!: CdrVisit

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'presenter_user_id' })
  presenter!: User

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'acting_as_user_id' })
  actingAsUser!: User | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
