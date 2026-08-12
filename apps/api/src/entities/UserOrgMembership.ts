import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm'
import { CdrEhrUser } from './CdrEhrUser'
import { Org } from './Org'
import { User } from './User'

@Entity('user_org_membership')
@Index('IX_user_org_membership_cdr_ehr_user', ['orgId', 'cdrEhrUserId'])
export class UserOrgMembership {
  @PrimaryColumn({ type: 'int', name: 'user_id' })
  userId!: number

  @PrimaryColumn({ type: 'int', name: 'org_id' })
  orgId!: number

  @Column({ type: 'boolean', default: false, name: 'is_admin' })
  isAdmin!: boolean

  @Column({ type: 'boolean', default: false, name: 'is_provider' })
  isProvider!: boolean

  /**
   * Non-clinical access: 0 none, 1 practice-wide, 2 selected operating units.
   * See `NONCLINICAL_SCOPES` in `@quiver/types`.
   */
  @Column({ type: 'tinyint', unsigned: true, default: 0, name: 'nonclinical_scope' })
  nonclinicalScope!: number

  /** Optional link to harvested vendor staff row for this org. */
  @Column({ type: 'int', nullable: true, name: 'cdr_ehr_user_id' })
  cdrEhrUserId!: number | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => CdrEhrUser, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'cdr_ehr_user_id' })
  cdrEhrUser!: CdrEhrUser | null
}
