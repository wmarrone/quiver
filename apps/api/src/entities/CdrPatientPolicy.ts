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
import { CdrSourceCapture } from './CdrSourceCapture'

@Entity('cdr_patient_policy')
@Index('IX_cdr_patient_policy_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_cdr_patient_policy_org_created', ['orgId', 'createdAt'])
@Index('IX_cdr_patient_policy_patient', ['orgId', 'patientId'])
@Index('UQ_cdr_patient_policy_org_ehr', ['orgId', 'ehrSystem', 'ehrId'], { unique: true })
export class CdrPatientPolicy {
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

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'carrier_name' })
  carrierName!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'plan_name' })
  planName!: string | null

  @Column({ type: 'text', nullable: true, name: 'plan_notes' })
  planNotes!: string | null

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'member_id' })
  memberId!: string | null

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'group_number' })
  groupNumber!: string | null

  @Column({ type: 'date', nullable: true, name: 'effective_date' })
  effectiveDate!: string | null

  @Column({ type: 'date', nullable: true, name: 'expiration_date' })
  expirationDate!: string | null

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'payer_id' })
  payerId!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'hearing_benefit_amount_cents' })
  hearingBenefitAmountCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'deductible_amount_cents' })
  deductibleAmountCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'copay_amount_cents' })
  copayAmountCents!: string | null

  @Column({ type: 'boolean', default: false, name: 'has_hearing_aid_benefit' })
  hasHearingAidBenefit!: boolean

  /**
   * Quiver-normalized plan/product type code; see POLICY_TYPES in `@quiver/types`.
   * Suno `policy_type` is translated in the EHR adapter before write.
   */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'policy_type' })
  policyType!: number | null

  /**
   * Quiver-normalized coverage rank code; see POLICY_RANKS in `@quiver/types`.
   * Suno `type` is translated in the EHR adapter before write.
   */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'policy_rank' })
  policyRank!: number | null

  /**
   * Quiver-normalized payer program category; see PAYER_TYPES in `@quiver/types`.
   * Suno insurance-policy field `coverage_type` is translated in the EHR adapter.
   */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'payer_type' })
  payerType!: number | null

  /**
   * Quiver-normalized policyholder relationship code; see POLICYHOLDER_RELATIONSHIPS
   * in `@quiver/types`. Suno `policyholder_relationship` is translated in the EHR
   * adapter before write.
   */
  @Column({
    type: 'tinyint',
    unsigned: true,
    nullable: true,
    name: 'policyholder_relationship',
  })
  policyholderRelationship!: number | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'verified_at' })
  verifiedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_updated_at' })
  ehrUpdatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_created_at' })
  ehrCreatedAt!: Date | null

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'ehr_carrier_id' })
  ehrCarrierId!: string | null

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
