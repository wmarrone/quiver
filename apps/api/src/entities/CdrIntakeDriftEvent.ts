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
import { generateSlug } from '@quiver/types'
import { CdrIngestionRun } from './CdrIngestionRun'
import { CdrIntakeFormAssignment } from './CdrIntakeFormAssignment'
import { CdrIntakeMappingVersion } from './CdrIntakeMappingVersion'
import { Org } from './Org'

/**
 * Non-PHI drift detection record for a Suno intake sync pass (QVR-221).
 * Stores counts and opaque Suno question IDs only (zero PHI or free text).
 */
@Entity('cdr_intake_drift_event')
@Index('UQ_cdr_intake_drift_event_slug', ['slug'], { unique: true })
@Index('IX_cdr_intake_drift_event_org_detected', ['orgId', 'detectedAt'])
@Index('IX_cdr_intake_drift_event_mapping_detected', ['mappingVersionId', 'detectedAt'])
export class CdrIntakeDriftEvent {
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

  @Column({ type: 'bigint', nullable: true, name: 'ingestion_run_id' })
  ingestionRunId!: string | null

  @Column({ type: 'int', unsigned: true, default: 0, name: 'submissions_checked_count' })
  submissionsCheckedCount!: number

  @Column({ type: 'int', unsigned: true, default: 0, name: 'drifted_submissions_count' })
  driftedSubmissionsCount!: number

  @Column({ type: 'json', name: 'unknown_question_ids_json' })
  unknownQuestionIdsJson!: string[]

  @Column({ type: 'json', name: 'missing_question_ids_json' })
  missingQuestionIdsJson!: string[]

  @Column({ type: 'json', name: 'changed_option_question_ids_json' })
  changedOptionQuestionIdsJson!: string[]

  @Column({ type: 'datetime', precision: 3, name: 'detected_at' })
  detectedAt!: Date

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

  @ManyToOne(() => CdrIngestionRun, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'ingestion_run_id' })
  ingestionRun!: CdrIngestionRun | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
