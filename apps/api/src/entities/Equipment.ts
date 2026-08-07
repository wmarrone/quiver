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

@Entity('equipment')
@Index('IX_equipment_org_deactivated', ['orgId', 'deactivatedAt'])
@Index('IX_equipment_assigned_to_user', ['assignedToUserId'])
export class Equipment {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  /** Code from `EQUIPMENT_CATEGORIES` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true })
  category!: number

  /**
   * Code from audiology or business equipment-type vocab depending on `category`.
   * Codes are independent per category.
   */
  @Column({ type: 'tinyint', unsigned: true, name: 'equipment_type' })
  equipmentType!: number

  @Column({ type: 'varchar', length: 255, nullable: true })
  make!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true })
  model!: string | null

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'serial_number' })
  serialNumber!: string | null

  /** Signed integer USD cents as string (MySQL/TypeORM bigint convention; matches CDR). */
  @Column({ type: 'bigint', nullable: true, name: 'purchase_cost_cents' })
  purchaseCostCents!: string | null

  @Column({ type: 'bigint', nullable: true, name: 'current_value_cents' })
  currentValueCents!: string | null

  @Column({ type: 'date', nullable: true, name: 'purchase_date' })
  purchaseDate!: string | null

  @Column({ type: 'date', nullable: true, name: 'warranty_expiration' })
  warrantyExpiration!: string | null

  /** Code from `EQUIPMENT_CONDITIONS` in `@quiver/types`. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true })
  condition!: number | null

  @Column({ type: 'tinyint', width: 1, name: 'is_spare', default: 0 })
  isSpare!: boolean

  @Column({ type: 'text', nullable: true })
  notes!: string | null

  /** Audiology-only; null for business equipment. */
  @Column({ type: 'date', nullable: true, name: 'calibration_date' })
  calibrationDate!: string | null

  /** Audiology-only; null for business equipment. */
  @Column({ type: 'date', nullable: true, name: 'calibration_due_date' })
  calibrationDueDate!: string | null

  /** Assignment applies to any category; nullable until staff module lands. */
  @Column({ type: 'int', nullable: true, name: 'assigned_to_user_id' })
  assignedToUserId!: number | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'assigned_to_user_id' })
  assignedToUser!: User | null

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) {
      this.slug = generateSlug()
    }
  }
}
