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
import { Location } from './Location'
import { Org } from './Org'

/**
 * Maps one EHR clinic record onto an operational {@link Location}.
 * A Location may have many clinic ids. One clinic id may attach to several
 * Locations; exactly one link per (org, ehr_system, ehr_id) is the CDR primary
 * (`cdr_primary_ehr_id` generated unique). Extra links are IWMS-only.
 */
@Entity('location_ehr_link')
@Index('IX_location_ehr_link_org_location', ['orgId', 'locationId'])
@Index('UQ_location_ehr_link_org_ehr_location', ['orgId', 'ehrSystem', 'ehrId', 'locationId'], {
  unique: true,
})
@Index('UQ_location_ehr_link_org_ehr_primary', ['orgId', 'ehrSystem', 'cdrPrimaryEhrId'], {
  unique: true,
})
export class LocationEhrLink {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', name: 'location_id' })
  locationId!: number

  /** Code from `EHR_SYSTEMS` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, name: 'ehr_system' })
  ehrSystem!: number

  /** Vendor clinic id (e.g. Suno clinic id). */
  @Column({ type: 'varchar', length: 128, name: 'ehr_id' })
  ehrId!: string

  @Column({ type: 'bigint', nullable: true, name: 'source_capture_id' })
  sourceCaptureId!: string | null

  /** Raw EHR-reported clinic name (provenance / diffing). */
  @Column({ type: 'varchar', length: 255, nullable: true, name: 'ehr_name' })
  ehrName!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_updated_at' })
  ehrUpdatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_created_at' })
  ehrCreatedAt!: Date | null

  /** Soft-deactivation of this EHR clinic record (not the operational Location). */
  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  /** CDR facts (visits, preferred clinic) follow this link when true. */
  @Column({ type: 'boolean', name: 'is_cdr_primary', default: true })
  isCdrPrimary!: boolean

  /**
   * STORED `IF(is_cdr_primary, ehr_id, NULL)`. Unique with org + ehr_system so
   * two primaries cannot exist for the same clinic id in one org.
   */
  @Column({
    type: 'varchar',
    length: 128,
    nullable: true,
    name: 'cdr_primary_ehr_id',
    insert: false,
    update: false,
    select: true,
    generatedType: 'STORED',
    asExpression: 'IF(`is_cdr_primary`, `ehr_id`, NULL)',
  })
  cdrPrimaryEhrId!: string | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => Location, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'location_id' })
  location!: Location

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
