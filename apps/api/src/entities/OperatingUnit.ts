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
 * Non-overlapping partition of a practice's locations.
 * Membership is `location.operating_unit_id` (nullable FK), not a join table.
 */
@Entity('operating_unit')
@Index('IX_operating_unit_org_deactivated', ['orgId', 'deactivatedAt'])
export class OperatingUnit {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 255 })
  name!: string

  /** Optional short code for imports / displays. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  code!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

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
