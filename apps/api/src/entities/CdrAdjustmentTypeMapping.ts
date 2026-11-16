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
 * Org-scoped role for one adjustment type. The type text is the grouped
 * spelling from the live population. Descriptions are not stored here.
 */
@Entity('cdr_adjustment_type_mapping')
@Index('UQ_cdr_adjustment_type_mapping_org_type', ['orgId', 'adjustmentType'], { unique: true })
export class CdrAdjustmentTypeMapping {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'varchar', length: 64, name: 'adjustment_type' })
  adjustmentType!: string

  /** price_concession | write_off | negotiated_rate. Other is not stored. */
  @Column({ type: 'varchar', length: 32 })
  role!: string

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
