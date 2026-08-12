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
import { OperatingUnit } from './OperatingUnit'
import { Org } from './Org'

@Entity('location')
@Index('IX_location_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('UQ_location_org_internal_code', ['orgId', 'internalCode'], { unique: true })
export class Location {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  /** Non-overlapping operating unit within the owning practice; null when unassigned. */
  @Column({ type: 'int', nullable: true, name: 'operating_unit_id' })
  operatingUnitId!: number | null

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

  @Column({ type: 'varchar', length: 10, nullable: true, name: 'phone_ext' })
  phoneExt!: string | null

  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'phone_type' })
  phoneType!: number | null

  @Column({ type: 'varchar', length: 320, nullable: true })
  email!: string | null

  /** Code from `CLINIC_TYPES` in `@quiver/types` (primary / satellite / mobile). */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'clinic_type' })
  clinicType!: number | null

  @Column({ type: 'varchar', length: 40, nullable: true })
  fax!: string | null

  @Column({ type: 'varchar', length: 512, nullable: true })
  website!: string | null

  @Column({ type: 'varchar', length: 32, nullable: true, name: 'tax_id' })
  taxId!: string | null

  @Column({ type: 'int', unsigned: true, nullable: true, name: 'square_footage' })
  squareFootage!: number | null

  @Column({ type: 'smallint', unsigned: true, nullable: true, name: 'treatment_room_count' })
  treatmentRoomCount!: number | null

  @Column({ type: 'varchar', length: 64, nullable: true, name: 'internal_code' })
  internalCode!: string | null

  /** IANA time-zone id (see `US_TIME_ZONES` in `@quiver/types`). */
  @Column({ type: 'varchar', length: 40, nullable: true, name: 'time_zone' })
  timeZone!: string | null

  /** Code from `LOCATION_TENURES` in `@quiver/types` (leased / owned). */
  @Column({ type: 'tinyint', unsigned: true, nullable: true })
  tenure!: number | null

  /** Meaningful when tenure is owned. */
  @Column({ type: 'tinyint', width: 1, nullable: true, name: 'has_mortgage' })
  hasMortgage!: boolean | null

  @Column({ type: 'date', nullable: true, name: 'occupied_since' })
  occupiedSince!: string | null

  /** Code from `OPERATING_SCHEDULES` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'operating_schedule' })
  operatingSchedule!: number | null

  /** Code from `OPERATIONAL_STATUSES` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true, name: 'operational_status' })
  operationalStatus!: number | null

  @Column({ type: 'date', nullable: true, name: 'acquired_date' })
  acquiredDate!: string | null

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

  @ManyToOne(() => OperatingUnit, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'operating_unit_id' })
  operatingUnit!: OperatingUnit | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
