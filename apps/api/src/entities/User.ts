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
 * MySQL table name `user` (quoted in migration DDL).
 */
@Entity('user')
@Index('IX_user_org_deactivated', ['orgId', 'deactivatedAt'])
export class User {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'varchar', length: 255, unique: true, nullable: true })
  email!: string | null

  @Column({ type: 'varchar', length: 100, name: 'first_name' })
  firstName!: string

  @Column({ type: 'varchar', length: 100, name: 'last_name' })
  lastName!: string

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'boolean', default: false, name: 'is_admin' })
  isAdmin!: boolean

  /** Clinical provider (Audiology / ENT practice only). */
  @Column({ type: 'boolean', default: false, name: 'is_provider' })
  isProvider!: boolean

  @Column({ type: 'varchar', length: 255, unique: true, nullable: true, name: 'cognito_sub' })
  cognitoSub!: string | null

  /**
   * Code from `USER_PROVISIONING_STATUSES` in `@quiver/types`
   * (ehr_imported / invited / active).
   */
  @Column({ type: 'tinyint', unsigned: true, name: 'provisioning_status', default: 3 })
  provisioningStatus!: number

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'last_login_at' })
  lastLoginAt!: Date | null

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
