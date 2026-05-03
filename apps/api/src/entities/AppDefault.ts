import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'

@Entity('app_default')
@Index('UQ_app_default_org_type_role_app', ['orgType', 'roleKey', 'appKey'], { unique: true })
export class AppDefault {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'tinyint', unsigned: true, name: 'org_type' })
  orgType!: number

  @Column({ type: 'varchar', length: 40, name: 'role_key' })
  roleKey!: string

  @Column({ type: 'varchar', length: 64, name: 'app_key' })
  appKey!: string

  @Column({ type: 'boolean', name: 'enabled' })
  enabled!: boolean

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date
}
