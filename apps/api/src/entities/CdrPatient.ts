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

@Entity('cdr_patient')
@Index('IX_cdr_patient_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_cdr_patient_org_created', ['orgId', 'createdAt'])
@Index('IX_cdr_patient_org_family_given', ['orgId', 'familyName', 'givenName'])
@Index('IX_cdr_patient_org_ehr_id', ['orgId', 'ehrId'])
@Index('UQ_cdr_patient_org_ehr', ['orgId', 'ehrSystem', 'ehrId'], { unique: true })
/** Migration 1745645100019. Multiple NULLs stay allowed after a merge clears the guid. */
@Index('UQ_cdr_patient_org_noah_guid', ['orgId', 'noahPatientGuid'], { unique: true })
@Index('IX_cdr_patient_org_noah_deleted', ['orgId', 'noahDeletedAt'])
@Index('IX_cdr_patient_noah_merged_into', ['noahMergedIntoPatientId'])
export class CdrPatient {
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

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'ehr_id' })
  ehrId!: string | null

  /** Noah ES patient GUID — authoritative cross-source patient identity for KB import and noah-sessions. */
  @Column({ type: 'varchar', length: 36, nullable: true, name: 'noah_patient_guid' })
  noahPatientGuid!: string | null

  /** Noah event time of a patient delete, or the tombstone created_at when Noah sent no transmission time. */
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'noah_deleted_at' })
  noahDeletedAt!: Date | null

  /** Noah-only chart that was merged away. The survivor is not an alias. */
  @Column({ type: 'int', nullable: true, name: 'noah_merged_into_patient_id' })
  noahMergedIntoPatientId!: number | null

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'given_name' })
  givenName!: string | null

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'family_name' })
  familyName!: string | null

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'middle_name' })
  middleName!: string | null

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'preferred_name' })
  preferredName!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'display_full_name' })
  displayFullName!: string | null

  /** Quiver-normalized honorific code; see PERSON_TITLES in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true })
  title!: number | null

  @Column({ type: 'date', nullable: true, name: 'date_of_birth', utc: true })
  dateOfBirth!: string | null

  @Column({ type: 'varchar', length: 20, nullable: true })
  sex!: string | null

  @Column({ type: 'varchar', length: 64, nullable: true })
  gender!: string | null

  /** Quiver-normalized marital status code; see MARITAL_STATUSES in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'marital_status' })
  maritalStatus!: number | null

  @Column({ type: 'varchar', length: 255, nullable: true })
  email!: string | null

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone!: string | null

  /** Quiver-normalized phone-type code; see PHONE_TYPES in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'phone_type' })
  phoneType!: number | null

  @Column({ type: 'varchar', length: 20, nullable: true, name: 'secondary_phone' })
  secondaryPhone!: string | null

  /** Quiver-normalized phone-type code; see PHONE_TYPES in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'secondary_phone_type' })
  secondaryPhoneType!: number | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'address_line1' })
  addressLine1!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'address_line2' })
  addressLine2!: string | null

  @Column({ type: 'varchar', length: 100, nullable: true })
  city!: string | null

  @Column({ type: 'varchar', length: 32, nullable: true })
  state!: string | null

  @Column({ type: 'varchar', length: 128, nullable: true })
  country!: string | null

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'postal_code' })
  postalCode!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'preferred_clinic_ehr_id' })
  preferredClinicEhrId!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'preferred_provider_ehr_id' })
  preferredProviderEhrId!: string | null

  /**
   * Quiver-normalized channel-preference code; see COMMUNICATION_METHODS in
   * `@quiver/types`. Vendor codes (e.g. Suno's numeric `preferred_communication_method`)
   * are translated to a Quiver code in the EHR adapter before write.
   */
  @Column({
    type: 'tinyint',
    unsigned: true,
    nullable: true,
    name: 'preferred_communication_method',
  })
  preferredCommunicationMethod!: number | null

  @Column({ type: 'boolean', default: false, name: 'do_not_email' })
  doNotEmail!: boolean

  @Column({ type: 'boolean', default: false, name: 'do_not_message' })
  doNotMessage!: boolean

  @Column({ type: 'varchar', length: 1024, nullable: true, name: 'photo_url' })
  photoUrl!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'referral_source_ehr_id' })
  referralSourceEhrId!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'referral_source_name' })
  referralSourceName!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'sub_referral_source_ehr_id' })
  subReferralSourceEhrId!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'sub_referral_source_name' })
  subReferralSourceName!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'primary_care_physician_name' })
  primaryCarePhysicianName!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'referring_physician_name' })
  referringPhysicianName!: string | null

  /**
   * Quiver-normalized CRM-segment code; see CRM_SEGMENTS in `@quiver/types`.
   * Vendor lifecycle codes (e.g. Suno's numeric `crm_segment`) are translated
   * to a Quiver code in the EHR adapter before write.
   */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'crm_segment' })
  crmSegment!: number | null

  @Column({ type: 'int', unsigned: true, nullable: true, name: 'unread_inbound_message_count' })
  unreadInboundMessageCount!: number | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_updated_at' })
  ehrUpdatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_created_at' })
  ehrCreatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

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
