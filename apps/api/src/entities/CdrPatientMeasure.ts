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
import { Org } from './Org'
import { CdrPatient } from './CdrPatient'
import { CdrPatientDevice } from './CdrPatientDevice'
import { CdrSourceCapture } from './CdrSourceCapture'
import { CdrVisit } from './CdrVisit'

@Entity('cdr_patient_measure')
@Index('IX_cdr_patient_measure_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_cdr_patient_measure_org_created', ['orgId', 'createdAt'])
@Index('IX_cdr_patient_measure_patient', ['orgId', 'patientId'])
@Index('IX_cdr_patient_measure_device', ['orgId', 'deviceId'])
@Index('IX_cdr_patient_measure_class_type_obs', [
  'orgId',
  'patientId',
  'classCode',
  'typeCode',
  'observedAt',
])
@Index('UQ_cdr_patient_measure_org_ehr', ['orgId', 'ehrSystem', 'ehrId'], { unique: true })
export class CdrPatientMeasure {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'patient_id' })
  patientId!: number

  @Column({ type: 'bigint', nullable: true, name: 'visit_id' })
  visitId!: string | null

  @Column({ type: 'int', nullable: true, name: 'device_id' })
  deviceId!: number | null

  @Column({ type: 'bigint', nullable: true, name: 'source_capture_id' })
  sourceCaptureId!: string | null

  /** Last source that won the measure. Rank is derived in noahMeasureSourceRank. */
  @Column({ type: 'varchar', length: 32, name: 'noah_source', default: 'suno_api' })
  noahSource!: string

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_system' })
  ehrSystem!: number | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'ehr_id' })
  ehrId!: string | null

  /** NOAH session the action was fetched under. Bullseye and ASI read this, not raw payload. */
  @Column({ type: 'varchar', length: 64, nullable: true, name: 'ehr_session_id' })
  ehrSessionId!: string | null

  @Column({ type: 'char', length: 4, name: 'class_code' })
  classCode!: string

  @Column({ type: 'char', length: 4, name: 'type_code' })
  typeCode!: string

  @Column({ type: 'json' })
  data!: Record<string, unknown>

  @Column({ type: 'smallint', unsigned: true, default: 1, name: 'data_schema_version' })
  dataSchemaVersion!: number

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'observed_at' })
  observedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_created_at' })
  ehrCreatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_updated_at' })
  ehrUpdatedAt!: Date | null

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

  @ManyToOne(() => CdrVisit, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'visit_id' })
  visit!: CdrVisit | null

  @ManyToOne(() => CdrPatientDevice, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'device_id' })
  device!: CdrPatientDevice | null

  @ManyToOne(() => CdrSourceCapture, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'source_capture_id' })
  sourceCapture!: CdrSourceCapture | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
