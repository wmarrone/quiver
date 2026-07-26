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

/**
 * Org-scoped mapping from FEE line-item description → TPA fee role.
 * Descriptions are derived live from cdr_line_item; this table stores only
 * the human-assigned role (not harvested).
 */
@Entity('cdr_fee_mapping')
@Index('UQ_cdr_fee_mapping_org_description', ['orgId', 'description'], { unique: true })
export class CdrFeeMapping {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'varchar', length: 255 })
  description!: string

  /** TPA fee role key (tpa_fitting_fee | tpa_testing_fee | tpa_addl | ignore). */
  @Column({ type: 'varchar', length: 30, name: 'fee_role' })
  feeRole!: string

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
