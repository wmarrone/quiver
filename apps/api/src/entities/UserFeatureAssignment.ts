import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm'
import { Org } from './Org'
import { User } from './User'
import { UserFeatureAssignmentPractice } from './UserFeatureAssignmentPractice'

@Entity('user_feature_assignment')
@Index('UQ_user_feature_assignment_slug', ['slug'], { unique: true })
@Index('IX_user_feature_assignment_org_feature', ['orgId', 'featureKey', 'revokedAt'])
@Index('IX_user_feature_assignment_user_org', ['userId', 'orgId', 'revokedAt'])
export class UserFeatureAssignment {
  @PrimaryGeneratedColumn({ type: 'int' })
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'user_id' })
  userId!: number

  @Column({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'varchar', length: 128, name: 'feature_key' })
  featureKey!: string

  @Column({ type: 'boolean', default: false, name: 'all_practices' })
  allPractices!: boolean

  @Column({ type: 'varchar', length: 32, name: 'reason_code' })
  reasonCode!: string

  @Column({ type: 'varchar', length: 500, nullable: true })
  note!: string | null

  @Column({ type: 'int', nullable: true, name: 'granted_by_user_id' })
  grantedByUserId!: number | null

  @Column({ type: 'datetime', precision: 3, name: 'granted_at' })
  grantedAt!: Date

  @Column({ type: 'varchar', length: 16, default: 'web', name: 'granted_via' })
  grantedVia!: string

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'revoked_at' })
  revokedAt!: Date | null

  @Column({ type: 'int', nullable: true, name: 'revoked_by_user_id' })
  revokedByUserId!: number | null

  @Column({ type: 'varchar', length: 16, nullable: true, name: 'revoked_via' })
  revokedVia!: string | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user!: User

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'granted_by_user_id' })
  grantedBy!: User | null

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'revoked_by_user_id' })
  revokedBy!: User | null

  @OneToMany(() => UserFeatureAssignmentPractice, (p) => p.assignment)
  practices!: UserFeatureAssignmentPractice[]
}
