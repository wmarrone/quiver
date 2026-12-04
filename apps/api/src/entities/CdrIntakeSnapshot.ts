import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm'
import {
  generateSlug,
  type Dssi11Outcome,
  type ImportedConsentRecord,
  type IntakeCompleteness,
  type IntakeSectionVerification,
  type IntakeUnmappedAnswer,
  type IntakeVerificationState,
} from '@quiver/types'
import { CdrIntakeFormAssignment } from './CdrIntakeFormAssignment'
import { CdrIntakeMappingVersion } from './CdrIntakeMappingVersion'
import { CdrSourceCapture } from './CdrSourceCapture'
import { Org } from './Org'

/**
 * Append-only immutable imported Suno intake snapshot (QVR-221).
 * A new `snapshot_version` is inserted only when `canonical_answers_sha256`
 * differs from the latest snapshot for `(org_id, suno_submission_id)`.
 */
@Entity('cdr_intake_snapshot')
@Index('UQ_cdr_intake_snapshot_slug', ['slug'], { unique: true })
@Index('UQ_cdr_intake_snapshot_sub_ver', ['orgId', 'sunoSubmissionId', 'snapshotVersion'], {
  unique: true,
})
@Index('IX_cdr_intake_snapshot_capture', ['sourceCaptureId'])
@Index('IX_cdr_intake_snapshot_org_submitted', ['orgId', 'submittedAt'])
export class CdrIntakeSnapshot {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'bigint', name: 'assignment_id' })
  assignmentId!: string

  @Column({ type: 'bigint', name: 'mapping_version_id' })
  mappingVersionId!: string

  @Column({ type: 'bigint', name: 'source_capture_id' })
  sourceCaptureId!: string

  @Column({ type: 'varchar', length: 64, name: 'suno_form_id' })
  sunoFormId!: string

  @Column({ type: 'varchar', length: 128, name: 'suno_submission_id' })
  sunoSubmissionId!: string

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'suno_patient_id' })
  sunoPatientId!: string | null

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'suno_appointment_id' })
  sunoAppointmentId!: string | null

  @Column({ type: 'int', unsigned: true, name: 'snapshot_version' })
  snapshotVersion!: number

  @Column({ type: 'char', length: 64, name: 'canonical_answers_sha256' })
  canonicalAnswersSha256!: string

  @Column({ type: 'varchar', length: 120, name: 'definition_slug' })
  definitionSlug!: string

  @Column({ type: 'int', unsigned: true, name: 'definition_version' })
  definitionVersion!: number

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'submitted_name' })
  submittedName!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'submitted_email' })
  submittedEmail!: string | null

  @Column({ type: 'datetime', precision: 3, name: 'original_submitted_at' })
  originalSubmittedAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'submitted_at' })
  submittedAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'suno_updated_at' })
  sunoUpdatedAt!: Date

  @Column({ type: 'datetime', precision: 3, name: 'imported_at' })
  importedAt!: Date

  @Column({ type: 'json', name: 'answers_json' })
  answersJson!: Record<string, unknown>

  @Column({ type: 'json', name: 'section_verification_json' })
  sectionVerificationJson!: IntakeSectionVerification

  @Column({ type: 'json', name: 'concept_verification_json' })
  conceptVerificationJson!: Record<string, IntakeVerificationState>

  @Column({ type: 'json', name: 'completeness_json' })
  completenessJson!: IntakeCompleteness

  @Column({ type: 'json', name: 'dssi11_json' })
  dssi11Json!: Dssi11Outcome

  @Column({ type: 'json', name: 'imported_consents_json' })
  importedConsentsJson!: ImportedConsentRecord[]

  @Column({ type: 'json', name: 'unmapped_answers_json' })
  unmappedAnswersJson!: IntakeUnmappedAnswer[]

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => CdrIntakeFormAssignment, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'assignment_id' })
  assignment!: CdrIntakeFormAssignment

  @ManyToOne(() => CdrIntakeMappingVersion, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'mapping_version_id' })
  mappingVersion!: CdrIntakeMappingVersion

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
