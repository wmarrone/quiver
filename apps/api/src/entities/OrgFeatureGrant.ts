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
 * Authoritative per-org feature grant. One explicit true/false row per
 * (org, role, feature). No wildcard role.
 */
@Entity('org_feature_grant')
@Index('UQ_org_feature_grant_org_role_feature', ['orgId', 'roleKey', 'featureKey'], {
  unique: true,
})
export class OrgFeatureGrant {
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
