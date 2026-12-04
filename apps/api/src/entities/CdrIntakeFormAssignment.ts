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
import { User } from './User'

/**
 * Practice-scoped Suno intake form assignment (QVR-221).
 * Soft-deleted via `deleted_at`; `active_org_id` generated column enforces at
 * most one active assignment per practice.
 */
@Entity('cdr_intake_form_assignment')
@Index('UQ_cdr_intake_form_assignment_slug', ['slug'], { unique: true })
@Index('IX_cdr_intake_form_assignment_org', ['orgId'])
export class CdrIntakeFormAssignment {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 64, name: 'suno_form_id' })
  sunoFormId!: string

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'suno_form_title' })
  sunoFormTitle!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'active_mapping_version_id' })
  activeMappingVersionId!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'last_drift_detected_at' })
  lastDriftDetectedAt!: Date | null

  @Column({ type: 'int', nullable: true, name: 'created_by_user_id' })
  createdByUserId!: number | null

  @Column({ type: 'int', nullable: true, name: 'updated_by_user_id' })
  updatedByUserId!: number | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deleted_at' })
  deletedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser!: User | null

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'updated_by_user_id' })
  updatedByUser!: User | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
