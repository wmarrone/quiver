import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'

@Entity('feature_default')
@Index('UQ_feature_default_org_type_role_feature', ['orgType', 'roleKey', 'featureKey'], {
  unique: true,
})
export class FeatureDefault {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'tinyint', unsigned: true, name: 'org_type' })
  orgType!: number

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
}
