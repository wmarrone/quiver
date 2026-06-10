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

@Entity('cdr_ehr_user')
@Index('IX_cdr_ehr_user_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_cdr_ehr_user_org_created', ['orgId', 'createdAt'])
@Index('IX_cdr_ehr_user_org_is_provider', ['orgId', 'isProvider'])
@Index('UQ_cdr_ehr_user_org_ehr', ['orgId', 'ehrSystem', 'ehrId'], { unique: true })
export class CdrEhrUser {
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

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'given_name' })
  givenName!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'family_name' })
  familyName!: string | null

  @Column({ type: 'varchar', length: 512, nullable: true, name: 'full_name' })
  fullName!: string | null

  @Column({ type: 'varchar', length: 320, nullable: true })
  email!: string | null

  @Column({ type: 'varchar', length: 40, nullable: true })
  phone!: string | null

  @Column({ type: 'varchar', length: 40, nullable: true })
  title!: string | null

  @Column({ type: 'varchar', length: 120, nullable: true })
  credentials!: string | null

  @Column({ type: 'varchar', length: 40, nullable: true, name: 'role_code' })
  roleCode!: string | null

  @Column({ type: 'boolean', default: false, name: 'is_provider' })
  isProvider!: boolean

  /** When true, Suno harvest must not overwrite `isProvider`. */
  @Column({ type: 'boolean', default: false, name: 'is_provider_overridden' })
  isProviderOverridden!: boolean

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_updated_at' })
  ehrUpdatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'ehr_created_at' })
  ehrCreatedAt!: Date | null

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
