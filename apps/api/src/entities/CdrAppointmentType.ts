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
import { CdrSourceCapture } from './CdrSourceCapture'

@Entity('cdr_appointment_type')
@Index('IX_cdr_appointment_type_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_cdr_appointment_type_org_created', ['orgId', 'createdAt'])
@Index('IX_cdr_appointment_type_org_quiver_key', ['orgId', 'quiverAppointmentTypeKey'])
@Index('UQ_cdr_appointment_type_org_ehr', ['orgId', 'ehrSystem', 'ehrId'], { unique: true })
export class CdrAppointmentType {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'bigint', name: 'source_capture_id' })
  sourceCaptureId!: string

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_system' })
  ehrSystem!: number | null

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'ehr_id' })
  ehrId!: string | null

  @Column({ type: 'varchar', length: 255 })
  name!: string

  @Column({ type: 'char', length: 7, nullable: true })
  color!: string | null

  @Column({ type: 'int', unsigned: true, nullable: true, name: 'default_duration_seconds' })
  defaultDurationSeconds!: number | null

  @Column({ type: 'boolean', default: false, name: 'is_web_schedule' })
  isWebSchedule!: boolean

  @Column({ type: 'varchar', length: 40, nullable: true, name: 'quiver_appointment_type_key' })
  quiverAppointmentTypeKey!: string | null

  /** TPA vs private-pay channel; human-mapped, orthogonal to quiverAppointmentTypeKey. */
  @Column({ type: 'varchar', length: 20, nullable: true, name: 'payer_channel' })
  payerChannel!: string | null

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_general_type' })
  ehrGeneralType!: number | null

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_patient_visibility' })
  ehrPatientVisibility!: number | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_updated_at' })
  ehrUpdatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_created_at' })
  ehrCreatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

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
