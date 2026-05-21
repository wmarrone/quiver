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
import { Org } from '../Org'
import { CdrPatient } from '../CdrPatient'
import { CdrSourceCapture } from '../CdrSourceCapture'

@Entity('cdr_invoice')
@Index('IX_cdr_invoice_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_cdr_invoice_org_created', ['orgId', 'createdAt'])
@Index('IX_cdr_invoice_patient', ['orgId', 'patientId'])
@Index('UQ_cdr_invoice_org_ehr', ['orgId', 'ehrSystem', 'ehrId'], { unique: true })
export class CdrInvoice {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'patient_id' })
  patientId!: number

  @Column({ type: 'bigint', name: 'source_capture_id' })
  sourceCaptureId!: string

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_system' })
  ehrSystem!: number | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'ehr_id' })
  ehrId!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'issued_at' })
  issuedAt!: Date | null

  @Column({ type: 'bigint', nullable: true, name: 'total_amount_cents' })
  totalAmountCents!: string | null

  @Column({ type: 'char', length: 3, default: 'USD' })
  currency!: string

  @Column({ type: 'varchar', length: 20, nullable: true })
  status!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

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
