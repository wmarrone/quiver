import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import { Org } from './Org'

/**
 * Per-org feature access override. `roleKey` of `'*'` means all roles in that org.
 */
@Entity('org_feature_override')
@Index('UQ_org_feature_override_org_role_feature', ['orgId', 'roleKey', 'featureKey'], {
  unique: true,
})
export class OrgFeatureOverride {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 40, name: 'role_key' })
  roleKey!: string

  @Column({ type: 'varchar', length: 64, name: 'feature_key' })
  featureKey!: string

  @Column({ type: 'boolean', name: 'enabled' })
  enabled!: boolean

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org
}
