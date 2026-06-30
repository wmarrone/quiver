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
import type { WorkflowItemStatus } from '@quiver/types'
import { WorkflowAssignment } from './WorkflowAssignment'
import { WorkflowDefinition } from './WorkflowDefinition'

@Entity('workflow_assignment_item')
@Index('IX_workflow_assignment_item_assignment', ['workflowAssignmentId'])
export class WorkflowAssignmentItem {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'int', name: 'workflow_assignment_id' })
  workflowAssignmentId!: number

  @Column({ type: 'int', name: 'workflow_definition_id' })
  workflowDefinitionId!: number

  @Column({ type: 'int', name: 'definition_version' })
  definitionVersion!: number

  @Column({ type: 'int', default: 0 })
  sequence!: number

  @Column({ type: 'boolean', name: 'is_required', default: true })
  isRequired!: boolean

  @Column({ type: 'int', nullable: true, name: 'prerequisite_item_id' })
  prerequisiteItemId!: number | null

  @Column({ type: 'varchar', length: 20, default: 'pending' })
  status!: WorkflowItemStatus

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'completed_at' })
  completedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => WorkflowAssignment, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workflow_assignment_id' })
  workflowAssignment!: WorkflowAssignment

  @ManyToOne(() => WorkflowDefinition, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'workflow_definition_id' })
  workflowDefinition!: WorkflowDefinition

  @ManyToOne(() => WorkflowAssignmentItem, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'prerequisite_item_id' })
  prerequisiteItem!: WorkflowAssignmentItem | null
}
