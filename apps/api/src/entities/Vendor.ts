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
import { Org } from './Org'

@Entity('vendor')
@Index('IX_vendor_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_vendor_default_contact', ['defaultContactId'])
export class Vendor {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 255 })
  name!: string

  @Column({ type: 'varchar', length: 512, nullable: true })
  website!: string | null

  @Column({ type: 'varchar', length: 40, nullable: true })
  phone!: string | null

  @Column({ type: 'varchar', length: 10, nullable: true, name: 'phone_ext' })
  phoneExt!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'address_line1' })
  addressLine1!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'address_line2' })
  addressLine2!: string | null

  @Column({ type: 'varchar', length: 100, nullable: true })
  city!: string | null

  @Column({ type: 'varchar', length: 100, nullable: true })
  state!: string | null

  @Column({ type: 'varchar', length: 20, nullable: true, name: 'postal_code' })
  postalCode!: string | null

  @Column({ type: 'varchar', length: 2, nullable: true })
  country!: string | null

  @Column({ type: 'text', nullable: true })
  notes!: string | null

  @Column({ type: 'int', nullable: true, name: 'default_contact_id' })
  defaultContactId!: number | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => Contact, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'default_contact_id' })
  defaultContact!: Contact | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
