import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm'
import { Org } from './Org'
import { UserFeatureAssignment } from './UserFeatureAssignment'

@Entity('user_feature_assignment_practice')
@Index('UQ_user_feature_assignment_practice_pair', ['assignmentId', 'practiceOrgId'], {
  unique: true,
})
@Index('IX_user_feature_assignment_practice_practice', ['practiceOrgId'])
export class UserFeatureAssignmentPractice {
  @PrimaryGeneratedColumn({ type: 'int' })
  id!: number

  @Column({ type: 'int', name: 'assignment_id' })
  assignmentId!: number

  @Column({ type: 'int', name: 'practice_org_id' })
  practiceOrgId!: number

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @ManyToOne(() => UserFeatureAssignment, (a) => a.practices, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'assignment_id' })
  assignment!: UserFeatureAssignment

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'practice_org_id' })
  practiceOrg!: Org
}
