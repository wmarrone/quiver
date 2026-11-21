import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import type { ConsentType } from '@quiver/types'

@Entity('consent_document')
export class ConsentDocument {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar', length: 24 })
  slug!: string

  @Column({ type: 'int', name: 'org_id', nullable: true })
  orgId!: number | null

  @Column({
    type: 'int',
    name: 'org_scope_id',
    generatedType: 'STORED',
    asExpression: 'IFNULL(`org_id`, 0)',
    insert: false,
    update: false,
  })
  orgScopeId!: number

  @Column({ type: 'varchar', length: 64, name: 'document_key' })
  documentKey!: string

  @Column({ type: 'varchar', length: 32, name: 'consent_type' })
  consentType!: ConsentType

  @Column({ type: 'varchar', length: 200, name: 'draft_title' })
  draftTitle!: string

  @Column({ type: 'varchar', length: 2000, name: 'draft_summary' })
  draftSummary!: string

  @Column({ type: 'mediumtext', name: 'draft_body' })
  draftBody!: string

  @Column({ type: 'int', name: 'draft_updated_by_user_id' })
  draftUpdatedByUserId!: number

  @CreateDateColumn({ type: 'datetime', precision: 3, name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'datetime', precision: 3, name: 'updated_at' })
  updatedAt!: Date
}
