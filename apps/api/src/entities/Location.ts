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
import { CdrSourceCapture } from './CdrSourceCapture'
import { Org } from './Org'

@Entity('location')
@Index('IX_location_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('UQ_location_org_ehr', ['orgId', 'ehrSystem', 'ehrId'], { unique: true })
export class Location {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  /** Code from `EHR_SYSTEMS` in `@quiver/types`; null for manually created locations. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'ehr_system' })
  ehrSystem!: number | null

  /** Vendor clinic id when projected from EHR harvest; null for manual locations. */
  @Column({ type: 'varchar', length: 128, nullable: true, name: 'ehr_id' })
  ehrId!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'source_capture_id' })
  sourceCaptureId!: string | null

  @Column({ type: 'varchar', length: 255 })
  name!: string

  @Column({ type: 'varchar', length: 20 })
  type!: string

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

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_updated_at' })
  ehrUpdatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_created_at' })
  ehrCreatedAt!: Date | null

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'phone_type' })
  phoneType!: number | null

  @Column({ type: 'varchar', length: 320, nullable: true })
  email!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  /** UTC calendar date when the location opened for patient care; optional override for reporting. */
  @Column({ type: 'date', nullable: true, name: 'opened_on' })
  openedOn!: string | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => CdrSourceCapture, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'source_capture_id' })
  sourceCapture!: CdrSourceCapture | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
