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
import type {
  WorkflowAssignmentStatus,
  WorkflowDeliveryApp,
  WorkflowDeliveryMethod,
  WorkflowVerificationPolicy,
} from '@quiver/types'
import { CdrPatient } from './CdrPatient'
import { Org } from './Org'
import { User } from './User'

@Entity('workflow_assignment')
@Index('IX_workflow_assignment_owner_org', ['ownerOrgId', 'deactivatedAt'])
@Index('IX_workflow_assignment_slug', ['slug'], { unique: true })
@Index('IX_workflow_assignment_status', ['status'])
export class WorkflowAssignment {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24, unique: true })
  slug!: string

  @Column({ type: 'int', name: 'owner_org_id' })
  ownerOrgId!: number

  @Column({ type: 'int', name: 'created_by_user_id' })
  createdByUserId!: number

  @Column({ type: 'int', name: 'created_in_org_id' })
  createdInOrgId!: number

  @Column({ type: 'varchar', length: 255, name: 'recipient_name' })
  recipientName!: string

  @Column({ type: 'varchar', length: 255, nullable: true, name: 'recipient_email' })
  recipientEmail!: string | null

  @Column({ type: 'varchar', length: 20, nullable: true, name: 'recipient_phone' })
  recipientPhone!: string | null

  @Column({ type: 'int', nullable: true, name: 'subject_patient_id' })
  subjectPatientId!: number | null

  @Column({ type: 'varchar', length: 20, name: 'delivery_method', default: 'email' })
  deliveryMethod!: WorkflowDeliveryMethod

  @Column({ type: 'varchar', length: 16, name: 'delivery_app', default: 'apex' })
  deliveryApp!: WorkflowDeliveryApp

  @Column({ type: 'varchar', length: 30, name: 'verification_policy', default: 'none' })
  verificationPolicy!: WorkflowVerificationPolicy

  @Column({ type: 'varchar', length: 20, default: 'draft' })
  status!: WorkflowAssignmentStatus

  @Column({ type: 'datetime', precision: 3, name: 'expires_at' })
  expiresAt!: Date

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'completed_at' })
  completedAt!: Date | null

  @Column({ type: 'boolean', name: 'is_test', default: false })
  isTest!: boolean

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'owner_org_id' })
  ownerOrg!: Org

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by_user_id' })
  createdByUser!: User

  @ManyToOne(() => Org, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_in_org_id' })
  createdInOrg!: Org

  @ManyToOne(() => CdrPatient, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'subject_patient_id' })
  subjectPatient!: CdrPatient | null

  @BeforeInsert()
  ensureSlug(): void {
    if (this.slug == null || this.slug.length === 0) {
      this.slug = generateSlug()
    }
  }
}
