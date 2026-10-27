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
import { Location } from './Location'
import { Org } from './Org'
import { CdrAppointmentType } from './CdrAppointmentType'
import { CdrEhrUser } from './CdrEhrUser'
import { CdrPatient } from './CdrPatient'
import { CdrSourceCapture } from './CdrSourceCapture'

@Entity('cdr_visit')
@Index('IX_cdr_visit_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_cdr_visit_org_scheduled_active', ['orgId', 'scheduledAt', 'deactivatedAt'])
@Index('IX_cdr_visit_org_started_active', ['orgId', 'startedAt', 'deactivatedAt'])
@Index('IX_cdr_visit_org_created', ['orgId', 'createdAt'])
@Index('IX_cdr_visit_patient_scheduled', ['orgId', 'patientId', 'scheduledAt'])
@Index('IX_cdr_visit_org_location', ['orgId', 'locationId'])
@Index('IX_cdr_visit_org_provider', ['orgId', 'providerEhrUserId'])
@Index('IX_cdr_visit_org_appointment_type', ['orgId', 'appointmentTypeId'])
@Index('IX_cdr_visit_org_anchor_active', ['orgId', 'visitAnchorAt', 'deactivatedAt'])
@Index('IX_cdr_visit_org_anchor_loc', ['orgId', 'visitAnchorAt', 'deactivatedAt', 'locationId'])
@Index('IX_cdr_visit_org_anchor_date_active', ['orgId', 'visitAnchorDate', 'deactivatedAt'])
@Index('IX_cdr_visit_org_anchor_date_loc', [
  'orgId',
  'visitAnchorDate',
  'deactivatedAt',
  'locationId',
])
@Index('UQ_cdr_visit_org_ehr', ['orgId', 'ehrSystem', 'ehrId'], { unique: true })
export class CdrVisit {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'patient_id' })
  patientId!: number

  @Column({ type: 'int', nullable: true, name: 'location_id' })
  locationId!: number | null

  @Column({ type: 'int', nullable: true, name: 'provider_ehr_user_id' })
  providerEhrUserId!: number | null

  @Column({ type: 'int', nullable: true, name: 'appointment_type_id' })
  appointmentTypeId!: number | null

  @Column({ type: 'bigint', name: 'source_capture_id' })
  sourceCaptureId!: string

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_system' })
  ehrSystem!: number | null

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'ehr_id' })
  ehrId!: string | null

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'ehr_provider_id' })
  ehrProviderId!: string | null

  @Column({ type: 'varchar', length: 40, nullable: true, name: 'ehr_appointment_type_id' })
  ehrAppointmentTypeId!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'scheduled_at' })
  scheduledAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'scheduled_end_at' })
  scheduledEndAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'started_at' })
  startedAt!: Date | null

  /**
   * COALESCE(scheduled_at, started_at) — VIRTUAL generated column (DB-owned).
   * Never written by upsertFact; insert/update are disabled.
   */
  @Column({
    type: 'datetime',
    precision: 3,
    nullable: true,
    name: 'visit_anchor_at',
    insert: false,
    update: false,
    select: true,
    generatedType: 'VIRTUAL',
    asExpression: 'COALESCE(`scheduled_at`, `started_at`)',
  })
  visitAnchorAt!: Date | null

  /**
   * Visit date (calendar date of the appointment). CSV rows use the UTC calendar date of the composed
   * stamp (Suno appointment_date). HTTP rows use the location's local date.
   * App-derived; not channel-owned.
   */
  @Column({ type: 'date', nullable: true, name: 'visit_anchor_date' })
  visitAnchorDate!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ended_at' })
  endedAt!: Date | null

  @Column({ type: 'varchar', length: 20, nullable: true })
  status!: string | null

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_status_code' })
  ehrStatusCode!: number | null

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_outcome_code' })
  ehrOutcomeCode!: number | null

  @Column({ type: 'varchar', length: 64, nullable: true })
  outcome!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'outcome_reason' })
  outcomeReason!: string | null

  @Column({ type: 'text', nullable: true, name: 'outcome_notes' })
  outcomeNotes!: string | null

  @Column({ type: 'boolean', nullable: true, name: 'is_opportunity' })
  isOpportunity!: boolean | null

  @Column({ type: 'boolean', nullable: true, name: 'companion_present' })
  companionPresent!: boolean | null

  @Column({ type: 'boolean', nullable: true, name: 'hearing_aid_demo_performed' })
  hearingAidDemoPerformed!: boolean | null

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'companion_type' })
  companionType!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'companion_name' })
  companionName!: string | null

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'patient_feedback_rating' })
  patientFeedbackRating!: string | null

  @Column({ type: 'text', nullable: true, name: 'patient_feedback_text' })
  patientFeedbackText!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'referral_source_name' })
  referralSourceName!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'sub_referral_source_name' })
  subReferralSourceName!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'created_by_name' })
  createdByName!: string | null

  @Column({ type: 'text', nullable: true, name: 'assigned_tags' })
  assignedTags!: string | null

  @Column({ type: 'text', nullable: true })
  notes!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_updated_at' })
  ehrUpdatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_created_at' })
  ehrCreatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  /** Last CSV-channel record stamp applied. Not `max()` with the other two. */
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'csv_source_updated_at' })
  csvSourceUpdatedAt!: Date | null

  /** Last API-channel record stamp applied. Not `max()` with the other two. */
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'api_source_updated_at' })
  apiSourceUpdatedAt!: Date | null

  /** Stamp of the write that last set shared columns. Not `max()` of the other two. */
  @Column({
    type: 'datetime',
    precision: 3,
    nullable: true,
    name: 'shared_fields_source_updated_at',
  })
  sharedFieldsSourceUpdatedAt!: Date | null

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

  @ManyToOne(() => Location, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'location_id' })
  location!: Location | null

  @ManyToOne(() => CdrEhrUser, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'provider_ehr_user_id' })
  providerEhrUser!: CdrEhrUser | null

  @ManyToOne(() => CdrAppointmentType, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'appointment_type_id' })
  appointmentType!: CdrAppointmentType | null

  @ManyToOne(() => CdrSourceCapture, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'source_capture_id' })
  sourceCapture!: CdrSourceCapture

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
