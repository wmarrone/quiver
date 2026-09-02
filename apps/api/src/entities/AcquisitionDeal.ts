import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import {
  generateSlug,
  type AcquisitionDealStage,
  type AcquisitionDealStatus,
  type AcquisitionInitiationTag,
  type AcquisitionNdaCoverage,
  type AcquisitionRofrDisposition,
  type AcquisitionTriState,
  type AcquisitionYesNo,
} from '@quiver/types'

@Entity('acquisition_deal')
@Index('IX_acquisition_deal_slug', ['slug'], { unique: true })
@Index('IX_acquisition_deal_org_stage', ['orgId', 'stage', 'status'])
@Index('IX_acquisition_deal_stage_status', ['stage', 'status'])
export class AcquisitionDeal {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  /** Network (not Practice Group) or Investor that owns this book. */
  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 80 })
  codename!: string

  @Column({ type: 'varchar', length: 200, name: 'legal_name' })
  legalName!: string

  @Column({ type: 'varchar', length: 200, nullable: true })
  dba!: string | null

  @Column({ type: 'varchar', length: 200, nullable: true, name: 'source_channel' })
  sourceChannel!: string | null

  @Column({ type: 'varchar', length: 200, nullable: true, name: 'broker_name' })
  brokerName!: string | null

  @Column({ type: 'varchar', length: 200, nullable: true, name: 'broker_company' })
  brokerCompany!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'broker_email' })
  brokerEmail!: string | null

  @Column({ type: 'varchar', length: 16, name: 'broker_umbrella_nda', default: 'unknown' })
  brokerUmbrellaNda!: AcquisitionTriState

  @Column({ type: 'varchar', length: 200, nullable: true, name: 'sourced_by' })
  sourcedBy!: string | null

  @Column({ type: 'date', nullable: true, name: 'sourced_on' })
  sourcedOn!: string | null

  @Column({ type: 'varchar', length: 200, nullable: true, name: 'owner_name' })
  ownerName!: string | null

  @Column({ type: 'int', unsigned: true, name: 'location_count', default: 0 })
  locationCount!: number

  @Column({ type: 'json' })
  states!: string[]

  @Column({ type: 'varchar', length: 200, nullable: true, name: 'ownership_type' })
  ownershipType!: string | null

  @Column({ type: 'varchar', length: 32, name: 'initiation_tag' })
  initiationTag!: AcquisitionInitiationTag

  @Column({ type: 'varchar', length: 200, nullable: true, name: 'primary_seller_contact_name' })
  primarySellerContactName!: string | null

  @Column({ type: 'varchar', length: 200, nullable: true, name: 'primary_seller_contact_role' })
  primarySellerContactRole!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'primary_seller_contact_email' })
  primarySellerContactEmail!: string | null

  @Column({ type: 'text', nullable: true })
  notes!: string | null

  @Column({ type: 'varchar', length: 32, name: 'nda_coverage', default: 'none' })
  ndaCoverage!: AcquisitionNdaCoverage

  @Column({ type: 'varchar', length: 8, name: 'nda_signed', default: 'no' })
  ndaSigned!: AcquisitionYesNo

  @Column({ type: 'date', nullable: true, name: 'nda_signed_on' })
  ndaSignedOn!: string | null

  @Column({ type: 'tinyint', width: 1, default: 0, name: 'nda_requesting' })
  ndaRequesting!: boolean

  @Column({ type: 'varchar', length: 8, name: 'loi_signed', default: 'no' })
  loiSigned!: AcquisitionYesNo

  @Column({ type: 'date', nullable: true, name: 'loi_signed_on' })
  loiSignedOn!: string | null

  @Column({ type: 'varchar', length: 16, name: 'rofr_disposition', default: 'unknown' })
  rofrDisposition!: AcquisitionRofrDisposition

  @Column({ type: 'varchar', length: 32 })
  stage!: AcquisitionDealStage

  @Column({ type: 'varchar', length: 16 })
  status!: AcquisitionDealStatus

  @Column({ type: 'varchar', length: 500, nullable: true, name: 'passed_dead_reason' })
  passedDeadReason!: string | null

  @Column({ type: 'tinyint', width: 1, default: 0 })
  revisit!: boolean

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'stage_changed_at' })
  stageChangedAt!: Date | null

  @Column({ type: 'int', nullable: true, name: 'stage_changed_by_user_id' })
  stageChangedByUserId!: number | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'name_contact_submitted_at' })
  nameContactSubmittedAt!: Date | null

  @Column({ type: 'int', name: 'created_by_user_id' })
  createdByUserId!: number

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
