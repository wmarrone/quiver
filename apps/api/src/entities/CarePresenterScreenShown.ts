import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm'
import { CarePresenterSession } from './CarePresenterSession'

/** One screen made live during a presenter session. Never stores what the screen displayed. */
@Entity('care_presenter_screen_shown')
@Index('UQ_care_presenter_screen_shown_seq', ['sessionId', 'seq'], { unique: true })
@Index('IX_care_presenter_screen_shown_org_visit', ['orgId', 'visitId'])
export class CarePresenterScreenShown {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'session_id' })
  sessionId!: number

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'bigint', name: 'visit_id' })
  visitId!: string

  @Column({ type: 'int' })
  seq!: number

  @Column({ type: 'varchar', length: 64, name: 'screen_key' })
  screenKey!: string

  @Column({ type: 'boolean', default: false, name: 'is_test_screen' })
  isTestScreen!: boolean

  /** `ready`, `not_ready`, or `not_applicable` at the moment it was shown. */
  @Column({ type: 'varchar', length: 16 })
  readiness!: string

  @Column({ type: 'datetime', precision: 3, name: 'shown_at' })
  shownAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'hidden_at' })
  hiddenAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @ManyToOne(() => CarePresenterSession, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'session_id' })
  session!: CarePresenterSession
}
