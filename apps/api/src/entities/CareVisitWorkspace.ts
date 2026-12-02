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
import { CdrVisit } from './CdrVisit'
import { Org } from './Org'
import { User } from './User'

/**
 * Visit-scoped Arrow Care counseling state store (QVR-268).
 * Single writer: `services/careVisitWorkspace/*`. No cached `patient_id` column.
 */
@Entity('care_visit_workspace')
@Index('UQ_care_visit_workspace_org_visit', ['orgId', 'cdrVisitId'], { unique: true })
@Index('IDX_care_visit_workspace_org_active', ['orgId', 'deactivatedAt'])
export class CareVisitWorkspace {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'bigint', name: 'cdr_visit_id' })
  cdrVisitId!: string

  @Column({ type: 'json', nullable: true, name: 'intake_review' })
  intakeReview!: unknown | null

  @Column({ type: 'int', name: 'intake_review_version', default: 0 })
  intakeReviewVersion!: number

  @Column({ type: 'json', nullable: true, name: 'ear_check' })
  earCheck!: unknown | null

  @Column({ type: 'int', name: 'ear_check_version', default: 0 })
  earCheckVersion!: number

  @Column({ type: 'json', nullable: true, name: 'results_outcome' })
  resultsOutcome!: unknown | null

  @Column({ type: 'int', name: 'results_outcome_version', default: 0 })
  resultsOutcomeVersion!: number

  @Column({ type: 'json', nullable: true, name: 'style_selection' })
  styleSelection!: unknown | null

  @Column({ type: 'int', name: 'style_selection_version', default: 0 })
  styleSelectionVersion!: number

  @Column({ type: 'json', nullable: true, name: 'coverage_presentation' })
  coveragePresentation!: unknown | null

  @Column({ type: 'int', name: 'coverage_presentation_version', default: 0 })
  coveragePresentationVersion!: number

  @Column({ type: 'json', nullable: true, name: 'baseline_goals' })
  baselineGoals!: unknown | null

  @Column({ type: 'int', name: 'baseline_goals_version', default: 0 })
  baselineGoalsVersion!: number

  @Column({ type: 'json', nullable: true, name: 'fit_verification' })
  fitVerification!: unknown | null

  @Column({ type: 'int', name: 'fit_verification_version', default: 0 })
  fitVerificationVersion!: number

  @Column({ type: 'json', nullable: true, name: 'first_listen' })
  firstListen!: unknown | null

  @Column({ type: 'int', name: 'first_listen_version', default: 0 })
  firstListenVersion!: number

  @Column({ type: 'int', nullable: true, name: 'updated_by_user_id' })
  updatedByUserId!: number | null

  @Column({ type: 'int', nullable: true, name: 'acting_as_user_id' })
  actingAsUserId!: number | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => CdrVisit, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'cdr_visit_id' })
  visit!: CdrVisit

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'updated_by_user_id' })
  updatedByUser!: User | null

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
