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

@Entity('cdr_clinic')
@Index('IX_cdr_clinic_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_cdr_clinic_org_created', ['orgId', 'createdAt'])
@Index('UQ_cdr_clinic_org_ehr', ['orgId', 'ehrSystem', 'ehrId'], { unique: true })
export class CdrClinic {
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

  @Column({ type: 'varchar', length: 128, nullable: true, name: 'ehr_id' })
  ehrId!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true })
  name!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'address_line1' })
  addressLine1!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'address_line2' })
  addressLine2!: string | null

  @Column({ type: 'varchar', length: 100, nullable: true })
  city!: string | null

  @Column({ type: 'varchar', length: 100, nullable: true })
  state!: string | null

  @Column({ type: 'char', length: 2, nullable: true })
  country!: string | null

  @Column({ type: 'varchar', length: 20, nullable: true, name: 'postal_code' })
  postalCode!: string | null

  @Column({ type: 'varchar', length: 40, nullable: true })
  phone!: string | null

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'phone_type' })
  phoneType!: number | null

  @Column({ type: 'varchar', length: 320, nullable: true })
  email!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_updated_at' })
  ehrUpdatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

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
