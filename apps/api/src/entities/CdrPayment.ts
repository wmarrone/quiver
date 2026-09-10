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
import { CdrInvoice } from './CdrInvoice'
import { CdrLineItem } from './CdrLineItem'
import { Location } from './Location'
import { Org } from './Org'
import { CdrPatient } from './CdrPatient'
import { CdrSourceCapture } from './CdrSourceCapture'

@Entity('cdr_payment')
@Index('IX_cdr_payment_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_cdr_payment_org_created', ['orgId', 'createdAt'])
@Index('IX_cdr_payment_patient', ['orgId', 'patientId'])
@Index('IX_cdr_payment_invoice', ['orgId', 'invoiceId'])
@Index('IX_cdr_payment_org_invoice_managed_care', ['orgId', 'invoiceId', 'managedCarePlan'])
@Index('IX_cdr_payment_line_item', ['orgId', 'lineItemId'])
@Index('IX_cdr_payment_org_paid_at', ['orgId', 'paidAt'])
@Index('IX_cdr_payment_org_legacy_ehr', ['orgId', 'legacyEhrId'])
@Index('UQ_cdr_payment_org_ehr', ['orgId', 'ehrSystem', 'ehrId'], { unique: true })
export class CdrPayment {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'patient_id' })
  patientId!: number

  @Column({ type: 'bigint', nullable: true, name: 'invoice_id' })
  invoiceId!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'line_item_id' })
  lineItemId!: string | null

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

  /** Pre-6a Charge ID or synthetic id. Set only by remap. Not unique. */
  @Column({ type: 'varchar', length: 255, nullable: true, name: 'legacy_ehr_id' })
  legacyEhrId!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'paid_at' })
  paidAt!: Date | null

  @Column({ type: 'bigint', nullable: true, name: 'amount_cents' })
  amountCents!: string | null

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'transaction_type' })
  transactionType!: string | null

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'payment_method' })
  paymentMethod!: string | null

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'payer_type' })
  payerType!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true })
  insurer!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'managed_care_plan' })
  managedCarePlan!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'charge_id' })
  chargeId!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'refund_reason' })
  refundReason!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'refunded_to' })
  refundedTo!: string | null

  @Column({ type: 'varchar', length: 64, nullable: true })
  region!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'payment_reference' })
  paymentReference!: string | null

  @Column({ type: 'text', nullable: true })
  description!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'sale_taxable_total_cents' })
  saleTaxableTotalCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'sale_non_taxable_total_cents' })
  saleNonTaxableTotalCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'sale_total_tax_cents' })
  saleTotalTaxCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'sale_total_cents' })
  saleTotalCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'sale_returns_total_cents' })
  saleReturnsTotalCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'sale_unpaid_total_tax_remaining_cents' })
  saleUnpaidTotalTaxRemainingCents!: string | null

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

  @ManyToOne(() => CdrInvoice, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'invoice_id' })
  invoice!: CdrInvoice | null

  @ManyToOne(() => CdrLineItem, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'line_item_id' })
  lineItem!: CdrLineItem | null

  @ManyToOne(() => Location, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'location_id' })
  location!: Location | null

  @ManyToOne(() => CdrEhrUser, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'staff_ehr_user_id' })
  staffEhrUser!: CdrEhrUser | null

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
