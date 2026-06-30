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
import type { WorkflowGrantType } from '@quiver/types'
import { User } from './User'
import { WorkflowAssignment } from './WorkflowAssignment'

@Entity('workflow_access_grant')
@Index('IX_workflow_access_grant_token_hash', ['tokenHash'], { unique: true })
@Index('IX_workflow_access_grant_assignment', ['workflowAssignmentId'])
@Index('IX_workflow_access_grant_expires', ['expiresAt'])
export class WorkflowAccessGrant {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'workflow_assignment_id' })
  workflowAssignmentId!: number

  @Column({ type: 'varchar', length: 20, name: 'grant_type' })
  grantType!: WorkflowGrantType

  @Column({ type: 'char', length: 64, name: 'token_hash' })
  tokenHash!: string

  @Column({ type: 'int', name: 'issued_by_user_id' })
  issuedByUserId!: number

  @Column({ type: 'boolean', name: 'verification_required', default: false })
  verificationRequired!: boolean

  @Column({ type: 'int', name: 'max_uses', default: 50 })
  maxUses!: number

  @Column({ type: 'int', name: 'use_count', default: 0 })
  useCount!: number

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'revoked_at' })
  revokedAt!: Date | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'last_used_at' })
  lastUsedAt!: Date | null

  @Column({ type: 'varchar', length: 45, nullable: true, name: 'last_used_ip' })
  lastUsedIp!: string | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => WorkflowAssignment, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workflow_assignment_id' })
  workflowAssignment!: WorkflowAssignment

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'issued_by_user_id' })
  issuedByUser!: User
}
