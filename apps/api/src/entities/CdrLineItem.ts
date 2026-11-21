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
import { CdrInvoice } from './CdrInvoice'
import { CdrSourceCapture } from './CdrSourceCapture'

@Entity('cdr_line_item')
@Index('IX_cdr_line_item_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_cdr_line_item_org_created', ['orgId', 'createdAt'])
@Index('IX_cdr_line_item_invoice', ['orgId', 'invoiceId'])
@Index('IX_cdr_line_item_org_type_code', ['orgId', 'typeCode', 'deactivatedAt'])
@Index('IX_cdr_line_item_org_legacy_ehr', ['orgId', 'legacyEhrId'])
@Index('UQ_cdr_line_item_org_ehr', ['orgId', 'ehrSystem', 'ehrId'], { unique: true })
@Index('IX_cdr_line_item_org_delivered', ['orgId', 'deliveredAt'])
@Index('IX_cdr_line_item_org_returned', ['orgId', 'returnedAt'])
@Index('IX_cdr_line_item_org_exchanged', ['orgId', 'exchangedAt'])
export class CdrLineItem {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'bigint', name: 'invoice_id' })
  invoiceId!: string

  @Column({ type: 'bigint', nullable: true, name: 'source_capture_id' })
  sourceCaptureId!: string | null

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_system' })
  ehrSystem!: number | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'ehr_id' })
  ehrId!: string | null

  /** Pre-6a synthetic / Charge-style id. Set only by remap. Not unique. */
  @Column({ type: 'varchar', length: 255, nullable: true, name: 'legacy_ehr_id' })
  legacyEhrId!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true })
  description!: string | null

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'item_type' })
  itemType!: string | null

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'item_subtype' })
  itemSubtype!: string | null

  @Column({ type: 'char', length: 4, nullable: true, name: 'type_code' })
  typeCode!: string | null

  @Column({ type: 'char', length: 4, nullable: true, name: 'subtype_code' })
  subtypeCode!: string | null

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'cpt_code' })
  cptCode!: string | null

  @Column({ type: 'decimal', precision: 12, scale: 3, nullable: true })
  quantity!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'unit_amount_cents' })
  unitAmountCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'total_amount_cents' })
  totalAmountCents!: string | null

  @Column({ type: 'boolean', nullable: true })
  taxable!: boolean | null

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'tax_rate' })
  taxRate!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'taxable_amount_cents' })
  taxableAmountCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'line_tax_cents' })
  lineTaxCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'cost_cents' })
  costCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'line_amount_paid_cents' })
  lineAmountPaidCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'line_amount_adjusted_cents' })
  lineAmountAdjustedCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'line_amount_returned_cents' })
  lineAmountReturnedCents!: string | null

  /** API-owned. Partner `/v1/sale-items/` `patient_responsibility`. Feed omits. */
  @Column({ type: 'bigint', nullable: true, name: 'patient_responsibility_cents' })
  patientResponsibilityCents!: string | null

  /** API-owned. Partner `/v1/sale-items/` `insurer_responsibility`. Feed omits. */
  @Column({ type: 'bigint', nullable: true, name: 'insurer_responsibility_cents' })
  insurerResponsibilityCents!: string | null

  /** API-owned. Partner `/v1/sale-items/` `billable`. Feed omits. */
  @Column({ type: 'boolean', nullable: true })
  billable!: boolean | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'returned_at' })
  returnedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'exchanged_at' })
  exchangedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'delivered_at' })
  deliveredAt!: Date | null

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'serial_number' })
  serialNumber!: string | null

  @Column({ type: 'varchar', length: 64, nullable: true })
  tier!: string | null

  /** Line-level channel label from Line Items CSV — not `cdr_patient.referral_source_name`. */
  @Column({ type: 'varchar', length: 255, nullable: true, name: 'referral_source' })
  referralSource!: string | null

  /** Line-level sub-channel label from Line Items CSV — not `cdr_patient.sub_referral_source_name`. */
  @Column({ type: 'varchar', length: 255, nullable: true, name: 'sub_referral_source' })
  subReferralSource!: string | null

  @Column({ type: 'date', nullable: true, name: 'manufacturer_warranty_expiration' })
  manufacturerWarrantyExpiration!: string | null

  @Column({ type: 'date', nullable: true, name: 'loss_and_damage_warranty_expiration' })
  lossAndDamageWarrantyExpiration!: string | null

  @Column({ type: 'text', nullable: true, name: 'assigned_tags' })
  assignedTags!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_created_at' })
  ehrCreatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_updated_at' })
  ehrUpdatedAt!: Date | null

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

  @ManyToOne(() => CdrInvoice, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'invoice_id' })
  invoice!: CdrInvoice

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
