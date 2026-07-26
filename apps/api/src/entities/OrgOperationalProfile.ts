import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import { generateSlug } from '@quiver/types'
import { Contact } from './Contact'
import { Org } from './Org'

/** Serialize string[] <-> JSON longtext for legal/DBA name lists. */
const stringArrayTransformer = {
  to: (value: string[] | null): string | null => (value == null ? null : JSON.stringify(value)),
  from: (value: string | null): string[] | null => {
    if (value == null || value === '') {
      return null
    }
    try {
      const parsed: unknown = JSON.parse(value)
      return Array.isArray(parsed) && parsed.every((x) => typeof x === 'string')
        ? (parsed as string[])
        : null
    } catch {
      return null
    }
  },
}

@Entity('org_operational_profile')
@Index('IX_org_operational_profile_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_org_operational_profile_owner_contact', ['ownerContactId'])
@Index('IX_org_operational_profile_primary_contact', ['primaryContactId'])
export class OrgOperationalProfile {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', unique: true, name: 'org_id' })
  orgId!: number

  @Column({
    type: 'longtext',
    nullable: true,
    name: 'legal_names',
    transformer: stringArrayTransformer,
  })
  legalNames!: string[] | null

  @Column({
    type: 'longtext',
    nullable: true,
    name: 'dba_names',
    transformer: stringArrayTransformer,
  })
  dbaNames!: string[] | null

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'tax_id' })
  taxId!: string | null

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'entity_structure' })
  entityStructure!: number | null

  @Column({ type: 'smallint', unsigned: true, nullable: true, name: 'year_founded' })
  yearFounded!: number | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'hq_address_line1' })
  hqAddressLine1!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'hq_address_line2' })
  hqAddressLine2!: string | null

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'hq_city' })
  hqCity!: string | null

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'hq_state' })
  hqState!: string | null

  @Column({ type: 'varchar', length: 20, nullable: true, name: 'hq_postal_code' })
  hqPostalCode!: string | null

  @Column({ type: 'varchar', length: 2, nullable: true, name: 'hq_country' })
  hqCountry!: string | null

  @Column({ type: 'date', nullable: true, name: 'acquisition_date' })
  acquisitionDate!: string | null

  @Column({ type: 'text', nullable: true })
  notes!: string | null

  @Column({ type: 'int', nullable: true, name: 'owner_contact_id' })
  ownerContactId!: number | null

  @Column({ type: 'int', nullable: true, name: 'primary_contact_id' })
  primaryContactId!: number | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @OneToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => Contact, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'owner_contact_id' })
  ownerContact!: Contact | null

  @ManyToOne(() => Contact, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'primary_contact_id' })
  primaryContact!: Contact | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
