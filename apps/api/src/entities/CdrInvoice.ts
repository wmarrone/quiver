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
import { CdrEhrUser } from './CdrEhrUser'
import { Location } from './Location'
import { Org } from './Org'
import { CdrPatient } from './CdrPatient'
import { CdrSourceCapture } from './CdrSourceCapture'
import { CdrVisit } from './CdrVisit'

@Entity('cdr_invoice')
@Index('IX_cdr_invoice_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_cdr_invoice_org_created', ['orgId', 'createdAt'])
@Index('IX_cdr_invoice_org_issued', ['orgId', 'issuedAt'])
@Index('IX_cdr_invoice_org_managed_care_plan', ['orgId', 'managedCarePlan'])
@Index('IX_cdr_invoice_patient', ['orgId', 'patientId'])
@Index('IX_cdr_invoice_org_location', ['orgId', 'locationId'])
@Index('IX_cdr_invoice_org_staff', ['orgId', 'staffEhrUserId'])
@Index('IX_cdr_invoice_org_visit', ['orgId', 'visitId'])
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

  @Column({ type: 'int', nullable: true, name: 'location_id' })
  locationId!: number | null

  @Column({ type: 'int', nullable: true, name: 'staff_ehr_user_id' })
  staffEhrUserId!: number | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'clinic_name' })
  clinicName!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'staff_name' })
  staffName!: string | null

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

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'payment_source' })
  paymentSource!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'payment_source_name' })
  paymentSourceName!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'managed_care_plan' })
  managedCarePlan!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'insurance_policy' })
  insurancePolicy!: string | null

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'claim_status' })
  claimStatus!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'visit_id' })
  visitId!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'referral_source' })
  referralSource!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'sub_referral_source' })
  subReferralSource!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'created_by_name' })
  createdByName!: string | null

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

  @ManyToOne(() => Location, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'location_id' })
  location!: Location | null

  @ManyToOne(() => CdrEhrUser, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'staff_ehr_user_id' })
  staffEhrUser!: CdrEhrUser | null

  @ManyToOne(() => CdrVisit, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'visit_id' })
  visit!: CdrVisit | null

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
