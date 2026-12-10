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
import { VendorContract } from './VendorContract'

@Entity('vendor_contract_rent_steps')
@Index('IX_vendor_contract_rent_step_org_active', ['orgId', 'deactivatedAt'])
@Index('IX_vendor_contract_rent_step_contract_active', ['vendorContractId', 'deactivatedAt'])
export class VendorContractRentStep {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'int', name: 'vendor_contract_id' })
  vendorContractId!: number

  @Column({ type: 'date', name: 'effective_date', utc: true })
  effectiveDate!: string

  @Column({ type: 'bigint', name: 'amount_cents' })
  amountCents!: string

  @Column({ type: 'text', nullable: true })
  note!: string | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  /**
   * STORED generated. Unique with vendor_contract_id while active.
   * Read-only so TypeORM does not insert or update it.
   */
  @Column({
    type: 'date',
    name: 'active_effective_date',
    nullable: true,
    generatedType: 'STORED',
    asExpression: 'CASE WHEN `deactivated_at` IS NULL THEN `effective_date` ELSE NULL END',
    insert: false,
    update: false,
  })
  activeEffectiveDate!: string | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => VendorContract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'vendor_contract_id' })
  vendorContract!: VendorContract

  @BeforeInsert()
  setSlugIfEmpty(): void {
    if (!this.slug) this.slug = generateSlug()
  }
}
