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
import type { WorkflowDefinitionSchema, WorkflowDefinitionStatus } from '@quiver/types'
import { Org } from './Org'

@Entity('workflow_definition')
@Index('IX_workflow_definition_slug_version', ['slug', 'version'], { unique: true })
@Index('IX_workflow_definition_status', ['status'])
export class WorkflowDefinition {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24 })
  slug!: string

  @Column({ type: 'int' })
  version!: number

  @Column({ type: 'varchar', length: 255 })
  title!: string

  @Column({ type: 'json' })
  schema!: WorkflowDefinitionSchema

  @Column({ type: 'boolean', name: 'is_phi', default: false })
  isPhi!: boolean

  @Column({ type: 'boolean', name: 'is_assignable', default: true })
  isAssignable!: boolean

  @Column({ type: 'varchar', length: 20, default: 'published' })
  status!: WorkflowDefinitionStatus

  @Column({ type: 'int', nullable: true, name: 'owner_org_id' })
  ownerOrgId!: number | null

  @Column({ type: 'datetime', precision: 3, nullable: true, name: 'deactivated_at' })
  deactivatedAt!: Date | null

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date

  @ManyToOne(() => Org, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'owner_org_id' })
  ownerOrg!: Org | null

  @BeforeInsert()
  ensureSlug(): void {
    if (this.slug == null || this.slug.length === 0) {
      this.slug = generateSlug()
    }
  }
}
