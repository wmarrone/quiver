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

@Entity('ops_license')
@Index('IX_ops_license_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_ops_license_location', ['locationId'])
@Index('IX_ops_license_contact', ['contactId'])
export class OpsLicense {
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

  /** Code from `LICENSE_TYPES` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, name: 'license_type' })
  licenseType!: number

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'issuing_authority' })
  issuingAuthority!: string | null

  @Column({ type: 'varchar', length: 255, name: 'license_number' })
  licenseNumber!: string

  @Column({ type: 'date', nullable: true, name: 'issued_date' })
  issuedDate!: string | null

  @Column({ type: 'date', nullable: true, name: 'expiration_date' })
  expirationDate!: string | null

  @Column({ type: 'date', nullable: true, name: 'renewal_date' })
  renewalDate!: string | null

  /** Code from `LICENSE_STATUSES` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true })
  status!: number | null

  @Column({ type: 'int', nullable: true, name: 'contact_id' })
  contactId!: number | null

  @Column({ type: 'varchar', length: 2048, nullable: true, name: 'portal_url' })
  portalUrl!: string | null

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
