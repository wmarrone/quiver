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
import { User } from './User'
import { WorkflowAccessGrant } from './WorkflowAccessGrant'

@Entity('audit_log')
@Index('IX_audit_actor_user_created', ['actorUserId', 'createdAt'])
@Index('IX_audit_resource_type_id_created', ['resourceType', 'resourceId', 'createdAt'])
@Index('IX_audit_actor_org_created', ['actorOrgId', 'createdAt'])
@Index('IX_audit_effective_org_created', ['effectiveOrgId', 'createdAt'])
@Index('IX_audit_acting_as_user_created', ['actingAsUserId', 'createdAt'])
@Index('IX_audit_action_created', ['action', 'createdAt'])
export class AuditLog {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ type: 'int', nullable: true, name: 'actor_user_id' })
  actorUserId!: number | null

  @Column({ type: 'int', name: 'actor_org_id' })
  actorOrgId!: number

  /** Organization context the action applied in (cross-org / effective org). */
  @Column({ type: 'int', nullable: true, name: 'effective_org_id' })
  effectiveOrgId!: number | null

  /** When set, `actor_user_id` is the operator; this is the impersonated user. */
  @Column({ type: 'int', nullable: true, name: 'acting_as_user_id' })
  actingAsUserId!: number | null

  /** Guest actor reference for accountless workflow access (INFRA-40). */
  @Column({ type: 'int', nullable: true, name: 'actor_grant_id' })
  actorGrantId!: number | null

  @Column({ type: 'varchar', length: 50 })
  action!: string

  @Column({ type: 'varchar', length: 50, name: 'resource_type' })
  resourceType!: string

  @Column({ type: 'int', name: 'resource_id', nullable: true })
  resourceId!: number | null

  @Column({ type: 'json' })
  details!: Record<string, unknown>

  @Column({ type: 'varchar', length: 512, nullable: true, name: 'user_agent' })
  userAgent!: string | null

  @Column({ type: 'varchar', length: 2048, nullable: true, name: 'request_path' })
  requestPath!: string | null

  @Column({ type: 'varchar', length: 16, nullable: true, name: 'request_method' })
  requestMethod!: string | null

  @Column({ type: 'varchar', length: 45, name: 'ip_address' })
  ipAddress!: string

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'actor_user_id' })
  actorUser!: User | null

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'acting_as_user_id' })
  actingAsUser!: User | null

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'actor_org_id' })
  actorOrg!: Org

  @ManyToOne(() => WorkflowAccessGrant, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'actor_grant_id' })
  actorGrant!: WorkflowAccessGrant | null
}
