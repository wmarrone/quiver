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
import type { ScoringProvenance, StoredScore, WorkflowResponseStatus } from '@quiver/types'
import { WorkflowAssignmentItem } from './WorkflowAssignmentItem'

@Entity('workflow_response')
@Index('UQ_workflow_response_item', ['workflowAssignmentItemId'], { unique: true })
export class WorkflowResponse {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'workflow_assignment_item_id' })
  workflowAssignmentItemId!: number

  @Column({ type: 'json' })
  answers!: Record<string, unknown>

  @Column({ type: 'json', nullable: true })
  scores!: StoredScore[] | null

  @Column({ type: 'json', name: 'scoring_provenance', nullable: true })
  scoringProvenance!: ScoringProvenance[] | null

  @Column({ type: 'varchar', length: 20, default: 'in_progress' })
  status!: WorkflowResponseStatus

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'submitted_at' })
  submittedAt!: Date | null

  @Column({ type: 'boolean', name: 'is_test', default: false })
  isTest!: boolean

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => WorkflowAssignmentItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workflow_assignment_item_id' })
  workflowAssignmentItem!: WorkflowAssignmentItem
}
