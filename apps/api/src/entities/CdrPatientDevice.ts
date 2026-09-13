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
import { CdrInvoice } from './CdrInvoice'
import { CdrLineItem } from './CdrLineItem'
import { CdrSourceCapture } from './CdrSourceCapture'

@Entity('cdr_patient_device')
@Index('IX_cdr_patient_device_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_cdr_patient_device_org_created', ['orgId', 'createdAt'])
@Index('IX_cdr_patient_device_patient', ['orgId', 'patientId'])
@Index('IX_cdr_patient_device_patient_ear_obs', ['orgId', 'patientId', 'ear', 'observedAt'])
@Index('IX_cdr_patient_device_org_invoice', ['orgId', 'invoiceId'])
@Index('IX_cdr_patient_device_org_line_item', ['orgId', 'lineItemId'])
@Index('UQ_cdr_patient_device_org_ehr', ['orgId', 'ehrSystem', 'ehrId'], { unique: true })
export class CdrPatientDevice {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'patient_id' })
  patientId!: number

  @Column({ type: 'bigint', nullable: true, name: 'source_capture_id' })
  sourceCaptureId!: string | null

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_system' })
  ehrSystem!: number | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'ehr_id' })
  ehrId!: string | null

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'serial_number' })
  serialNumber!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true })
  model!: string | null

  @Column({ type: 'tinyint', unsigned: true, nullable: true })
  ear!: number | null

  @Column({ type: 'char', length: 4, nullable: true, name: 'type_code' })
  typeCode!: string | null

  @Column({ type: 'char', length: 4, nullable: true, name: 'subtype_code' })
  subtypeCode!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'observed_at' })
  observedAt!: Date | null

  @Column({ type: 'boolean', nullable: true, name: 'has_sale' })
  hasSale!: boolean | null

  @Column({ type: 'boolean', nullable: true, name: 'is_in_use' })
  isInUse!: boolean | null

  @Column({ type: 'boolean', nullable: true, name: 'is_active' })
  isActive!: boolean | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'discarded_at' })
  discardedAt!: Date | null

  @Column({ type: 'bigint', nullable: true, name: 'invoice_id' })
  invoiceId!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'line_item_id' })
  lineItemId!: string | null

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

  @ManyToOne(() => CdrSourceCapture, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'source_capture_id' })
  sourceCapture!: CdrSourceCapture | null

  @ManyToOne(() => CdrInvoice, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'invoice_id' })
  invoice!: CdrInvoice | null

  @ManyToOne(() => CdrLineItem, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'line_item_id' })
  lineItem!: CdrLineItem | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
