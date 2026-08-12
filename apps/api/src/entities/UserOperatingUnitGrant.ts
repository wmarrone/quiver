import { Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm'
import { OperatingUnit } from './OperatingUnit'
import { Org } from './Org'
import { User } from './User'

/**
 * Operating-unit grants for a practice membership when
 * `user_org_membership.nonclinical_scope` is `units`.
 */
@Entity('user_operating_unit_grant')
@Index('IX_user_operating_unit_grant_org', ['orgId'])
@Index('IX_user_operating_unit_grant_unit', ['operatingUnitId'])
export class UserOperatingUnitGrant {
  @PrimaryColumn({ type: 'int', name: 'user_id' })
  userId!: number

  @PrimaryColumn({ type: 'int', name: 'org_id' })
  orgId!: number

  @PrimaryColumn({ type: 'int', name: 'operating_unit_id' })
  operatingUnitId!: number

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user!: User

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'org_id' })
  org!: Org

  @ManyToOne(() => OperatingUnit, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'operating_unit_id' })
  operatingUnit!: OperatingUnit
}
