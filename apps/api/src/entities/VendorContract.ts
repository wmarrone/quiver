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
import { Contact } from './Contact'
import { Location } from './Location'
import { Org } from './Org'
import { Vendor } from './Vendor'

@Entity('vendor_contract')
@Index('IX_vendor_contract_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_vendor_contract_vendor', ['vendorId'])
@Index('IX_vendor_contract_location', ['locationId'])
@Index('IX_vendor_contract_contact', ['contactId'])
export class VendorContract {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  /** Code from `OPS_SCOPES` in `@quiver/types` (`location` | `practice`). */
  @Column({ type: 'tinyint', unsigned: true })
  scope!: number

  /** Set when scope=location; null when scope=practice. */
  @Column({ type: 'int', nullable: true, name: 'location_id' })
  locationId!: number | null

  @Column({ type: 'int', name: 'vendor_id' })
  vendorId!: number

  /** Code from `CONTRACT_TYPES` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, name: 'contract_type' })
  contractType!: number

  /** Code from `INSURANCE_TYPES`; meaningful only when contractType=insurance. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'insurance_type' })
  insuranceType!: number | null

  @Column({ type: 'text', nullable: true })
  description!: string | null

  /** Signed integer USD cents as string (MySQL/TypeORM bigint convention; matches CDR). */
  @Column({ type: 'bigint', nullable: true, name: 'amount_cents' })
  amountCents!: string | null

  /** Code from `BILLING_FREQUENCIES` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'billing_frequency' })
  billingFrequency!: number | null

  @Column({ type: 'date', nullable: true, name: 'start_date' })
  startDate!: string | null

  @Column({ type: 'date', nullable: true, name: 'end_date' })
  endDate!: string | null

  @Column({ type: 'date', nullable: true, name: 'renewal_date' })
  renewalDate!: string | null

  @Column({ type: 'tinyint', width: 1, name: 'auto_renew', default: 0 })
  autoRenew!: boolean

  @Column({ type: 'int', nullable: true, name: 'cancellation_notice_days' })
  cancellationNoticeDays!: number | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'account_number' })
  accountNumber!: string | null

  @Column({ type: 'int', nullable: true, name: 'contact_id' })
  contactId!: number | null

  @Column({ type: 'varchar', length: 2048, nullable: true, name: 'portal_url' })
  portalUrl!: string | null

  /** Code from `CONTRACT_STATUSES` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true })
  status!: number | null

  @Column({ type: 'text', nullable: true })
  notes!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => Location, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'location_id' })
  location!: Location | null

  @ManyToOne(() => Vendor, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'vendor_id' })
  vendor!: Vendor

  @ManyToOne(() => Contact, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'contact_id' })
  contact!: Contact | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
